import { Router } from 'express'
import { and, eq, exists, inArray, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, crmOpportunityCoverage, demoProducts, demos } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { getStageOutcomeMap } from '../../services/crm/stageOutcomes.js'
import { cleanReviewPick } from '../../../shared/demoReview.js'
import { demoWasHeld } from '../../../shared/demoDashboard.js'
import { stageOutcomeOf } from '../../../shared/stageOutcomes.js'
import { summarizeDemoOutcomes, type DemoOutcomeInput } from '../../../shared/demoOutcomes.js'
import { parseMemberIds, parseProductIds, parseWeekShift, resolveTeamScope, windowFor } from './shared.js'

export const demoOutcomesDashRoutes = Router()

// GET /api/dashboards/demo-outcomes?teamId=&weeks=&userIds=&productIds=
// Demo Outcomes (v1.596.0, src/shared/demoOutcomes.ts): the deals behind the
// held demos of the teams in scope, and what they did next. Team level only:
// no person is named. A demo's Opportunity comes from its activity when the
// caller may read it (submitted, or their own; CLAUDE.md §21), else from the
// demo's own snapshot; a demo whose activity is someone else's draft counts as
// held with no deal. Whether the deal is open, won or lost comes from the
// activity's nightly snapshot, else the pipeline snapshot
// (crm_opportunity_coverage), under Admin → Sales Stages. Reads Postgres only:
// no CRM, calendar or AI call. The record id never leaves the server.
demoOutcomesDashRoutes.get('/demo-outcomes', requireDemosEnabled, requireDashboardAccess('demoOutcomes'), async (req, res) => {
  const callerId = req.user!.id
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const teamIds = (await resolveTeamScope(req, teamId)) ?? []
  if (teamIds.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }

  const weeksBack = Number(req.query['weeks'] ?? 12)
  const { rangeStart, rangeEnd } = windowFor(req, Number.isFinite(weeksBack) ? weeksBack : 12, parseWeekShift(req.query['weekShift']))
  const memberIds = parseMemberIds(req.query['userIds'])
  const productIds = parseProductIds(req.query['productIds'])
  const at = sql`coalesce(${demos.runStartedAt}, ${demos.scheduledStart})`

  const rows = await db
    .select({
      id: demos.id, status: demos.status, disposition: demos.disposition,
      scheduledStart: demos.scheduledStart, runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt,
      assessment: demos.reviewAssessment, nextStep: demos.reviewNextStep,
      activityId: demos.activityId,
      snapType: demos.crmWhatType, snapId: demos.crmWhatId, snapName: demos.crmWhatName, snapAccount: demos.crmAccountName,
      snapStage: demos.crmSalesStage, snapAmount: demos.crmAmount,
      actOwnerId: activities.userId, actStatus: activities.status,
      actType: activities.crmWhatType, actWhatId: activities.crmWhatId, actWhatName: activities.crmWhatName, actAccount: activities.crmAccountName,
      actStage: activities.salesStage, actClosed: activities.crmIsClosed, actWon: activities.crmIsWon, actAcv: activities.acv,
    })
    .from(demos)
    .leftJoin(activities, eq(activities.id, demos.activityId))
    .where(and(
      inArray(demos.teamId, teamIds),
      // No Date in a raw sql template (CLAUDE.md §18): ISO text cast to timestamptz.
      sql`${at} >= ${rangeStart.toISOString()}::timestamptz`,
      sql`${at} <= ${rangeEnd.toISOString()}::timestamptz`,
      ...(memberIds.length > 0 ? [inArray(demos.userId, memberIds)] : []),
      ...(productIds.length > 0
        ? [exists(db.select({ one: sql`1` }).from(demoProducts).where(and(eq(demoProducts.demoId, demos.id), inArray(demoProducts.productId, productIds))))]
        : []),
    ))

  interface Picked { id: string; at: string; assessment: unknown; nextStep: unknown; opp: { id: string; name: string | null; account: string | null; stage: string | null; closed: boolean | null; won: boolean | null; acv: number | null } | null }
  const held: Picked[] = []
  for (const r of rows) {
    const iso = (d: Date | null): string | null => (d ? d.toISOString() : null)
    if (!demoWasHeld({ status: r.status, disposition: r.disposition, runEndedAt: iso(r.runEndedAt) })) continue
    const when = r.runStartedAt ?? r.scheduledStart
    if (!when) continue
    const num = (v: string | null): number | null => (v === null ? null : Number(v))
    let opp: Picked['opp'] = null
    if (r.activityId) {
      const readable = r.actStatus === 'submitted' || r.actOwnerId === callerId
      if (readable && r.actWhatId) {
        if (r.actType === 'Opportunity') opp = { id: r.actWhatId, name: r.actWhatName, account: r.actAccount, stage: r.actStage, closed: r.actClosed, won: r.actWon, acv: num(r.actAcv) }
      } else if (readable && r.snapId && r.snapType === 'Opportunity') {
        opp = { id: r.snapId, name: r.snapName, account: r.snapAccount, stage: r.snapStage, closed: null, won: null, acv: num(r.snapAmount) }
      }
    } else if (r.snapId && r.snapType === 'Opportunity') {
      opp = { id: r.snapId, name: r.snapName, account: r.snapAccount, stage: r.snapStage, closed: null, won: null, acv: num(r.snapAmount) }
    }
    held.push({ id: r.id, at: when.toISOString(), assessment: r.assessment, nextStep: r.nextStep, opp })
  }

  const oppIds = [...new Set(held.flatMap((h) => (h.opp ? [h.opp.id] : [])))]
  const coverage = new Map<string, { stage: string | null; closed: boolean; won: boolean; acv: number | null }>()
  const projectAt = new Map<string, string>()
  if (oppIds.length > 0) {
    const cov = await db
      .select({ oppId: crmOpportunityCoverage.oppId, stage: crmOpportunityCoverage.stageName, closed: crmOpportunityCoverage.isClosed, won: crmOpportunityCoverage.isWon, totalAcv: crmOpportunityCoverage.totalAcv, amount: crmOpportunityCoverage.amount })
      .from(crmOpportunityCoverage)
      .where(inArray(crmOpportunityCoverage.oppId, oppIds))
    for (const c of cov) coverage.set(c.oppId, { stage: c.stage, closed: c.closed, won: c.won, acv: c.totalAcv !== null ? Number(c.totalAcv) : c.amount !== null ? Number(c.amount) : null })
    // The latest submitted activity on each deal that links a Project, for the evaluation follow-through.
    const projects = await db
      .select({ oppId: activities.crmWhatId, day: sql<string>`to_char(max(${activities.startDatetime}), 'YYYY-MM-DD')` })
      .from(activities)
      .where(and(inArray(activities.teamId, teamIds), eq(activities.status, 'submitted'), inArray(activities.crmWhatId, oppIds), isNotNull(activities.crmRelatedId)))
      .groupBy(activities.crmWhatId)
    for (const p of projects) if (p.oppId && p.day) projectAt.set(p.oppId, p.day)
  }

  const stageMap = await getStageOutcomeMap()
  const input = held.map((h): DemoOutcomeInput => {
    const next = cleanReviewPick(h.nextStep)
    const cov = h.opp ? coverage.get(h.opp.id) : undefined
    // The activity's nightly snapshot, unless the pipeline snapshot already has the deal closed and it doesn't.
    const state = h.opp && cov && cov.closed && !h.opp.closed
      ? { stage: cov.stage ?? h.opp.stage, isClosed: cov.closed, isWon: cov.won }
      : { stage: h.opp?.stage ?? cov?.stage ?? null, isClosed: h.opp?.closed ?? cov?.closed, isWon: h.opp?.won ?? cov?.won }
    return {
      demoId: h.id, at: h.at,
      assessmentCategory: cleanReviewPick(h.assessment)?.category ?? null,
      nextStep: next ? { key: next.key, label: next.label } : null,
      deal: h.opp ? {
        key: h.opp.id, name: h.opp.name, accountName: h.opp.account,
        stage: state.stage,
        outcome: stageOutcomeOf(state, stageMap),
        acv: h.opp.acv ?? cov?.acv ?? 0,
      } : null,
    }
  })
  res.json({ data: summarizeDemoOutcomes(input, projectAt), error: null, meta: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() } })
})
