import { Router } from 'express'
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, activityProducts, demoCompetitorCards, demoProducts, demos, products } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { isDemosEnabled } from '../../services/demos/settings.js'
import { getStageOutcomeMap } from '../../services/crm/stageOutcomes.js'
import { cleanReviewPick } from '../../../shared/demoReview.js'
import { cleanRunState } from '../../../shared/demoRun.js'
import { demoWasHeld } from '../../../shared/demoDashboard.js'
import { stageOutcomeOf } from '../../../shared/stageOutcomes.js'
import { summarizeProductFit, type ProductFitActivity, type ProductFitDemo } from '../../../shared/productFit.js'
import { dateWindow, parseDateBasis, parseMemberIds, parseProductIds, parseWeekShift, resolveTeamScope, windowFor } from './shared.js'

export const productFitDashRoutes = Router()

// GET /api/dashboards/product-fit?teamId=&weeks=&userIds=&productIds=&dateBasis=
// Product Fit and Revenue (v1.600.0, src/shared/productFit.ts): per product,
// the hours of the scope's submitted activities that name it, the deals those
// activities are on (open / Won / Lost under Admin → Sales Stages, one amount
// per deal) and, while Demos is on, how its held demos were assessed and which
// competitors came up. A deal or demo with several products counts under each.
// Team level only: no person is named and the record id never leaves the
// server. Reads Postgres only: no CRM, calendar or AI call.
productFitDashRoutes.get('/product-fit', requireDashboardAccess('productFit'), async (req, res) => {
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const teamIds = (await resolveTeamScope(req, teamId)) ?? []
  if (teamIds.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }

  const weeksBack = Number(req.query['weeks'] ?? 12)
  const { rangeStart, rangeEnd } = windowFor(req, Number.isFinite(weeksBack) ? weeksBack : 12, parseWeekShift(req.query['weekShift']))
  const memberIds = parseMemberIds(req.query['userIds'])
  const productIds = parseProductIds(req.query['productIds'])

  const actRows = await db
    .select({
      id: activities.id, productId: activityProducts.productId, hours: activities.effortHours,
      whatType: activities.crmWhatType, whatId: activities.crmWhatId, acv: activities.acv,
      stage: activities.salesStage, closed: activities.crmIsClosed, won: activities.crmIsWon,
    })
    .from(activities)
    .innerJoin(activityProducts, eq(activityProducts.activityId, activities.id))
    .where(and(
      inArray(activities.teamId, teamIds),
      eq(activities.isArchived, false),
      eq(activities.status, 'submitted'),
      ...dateWindow(parseDateBasis(req.query['dateBasis']), rangeStart, rangeEnd),
      ...(memberIds.length > 0 ? [inArray(activities.userId, memberIds)] : []),
      ...(productIds.length > 0 ? [inArray(activityProducts.productId, productIds)] : []),
    ))

  const stageMap = await getStageOutcomeMap()
  const byActivity = new Map<string, ProductFitActivity>()
  for (const r of actRows) {
    const seen = byActivity.get(r.id)
    if (seen) { seen.productIds.push(r.productId); continue }
    byActivity.set(r.id, {
      productIds: [r.productId],
      hours: Number(r.hours),
      deal: r.whatType === 'Opportunity' && r.whatId
        ? { key: r.whatId, outcome: stageOutcomeOf({ stage: r.stage, isClosed: r.closed, isWon: r.won }, stageMap), acv: r.acv === null ? 0 : Number(r.acv) }
        : null,
    })
  }

  let demoInput: ProductFitDemo[] | null = null
  if (await isDemosEnabled()) {
    const at = sql`coalesce(${demos.runStartedAt}, ${demos.scheduledStart})`
    const demoRows = await db
      .select({ id: demos.id, status: demos.status, disposition: demos.disposition, runEndedAt: demos.runEndedAt, assessment: demos.reviewAssessment, runState: demos.runState })
      .from(demos)
      .where(and(
        inArray(demos.teamId, teamIds),
        ne(demos.status, 'abandoned'),
        // No Date in a raw sql template (CLAUDE.md §18): ISO text cast to timestamptz.
        sql`${at} >= ${rangeStart.toISOString()}::timestamptz`,
        sql`${at} <= ${rangeEnd.toISOString()}::timestamptz`,
        ...(memberIds.length > 0 ? [inArray(demos.userId, memberIds)] : []),
      ))
    const held = demoRows.filter((d) => demoWasHeld({ status: d.status, disposition: d.disposition, runEndedAt: d.runEndedAt ? d.runEndedAt.toISOString() : null }))
    const links = held.length === 0 ? [] : await db
      .select({ demoId: demoProducts.demoId, productId: demoProducts.productId })
      .from(demoProducts)
      .where(and(
        inArray(demoProducts.demoId, held.map((d) => d.id)),
        ...(productIds.length > 0 ? [inArray(demoProducts.productId, productIds)] : []),
      ))
    const productsOf = new Map<string, string[]>()
    for (const l of links) productsOf.set(l.demoId, [...(productsOf.get(l.demoId) ?? []), l.productId])
    const states = new Map(held.map((d) => [d.id, cleanRunState(d.runState)]))
    const cardIds = [...new Set([...states.values()].flatMap((s) => s.competitorIds))]
    const cards = cardIds.length === 0 ? [] : await db
      .select({ id: demoCompetitorCards.id, name: demoCompetitorCards.competitor })
      .from(demoCompetitorCards)
      .where(inArray(demoCompetitorCards.id, cardIds))
    const cardName = new Map(cards.map((c) => [c.id, c.name]))
    demoInput = held.map((d) => ({
      productIds: productsOf.get(d.id) ?? [],
      assessmentCategory: cleanReviewPick(d.assessment)?.category ?? null,
      competitors: states.get(d.id)!.competitorIds.flatMap((id) => { const n = cardName.get(id); return n ? [n] : [] }),
    }))
  }

  const usedIds = [...new Set([...[...byActivity.values()].flatMap((a) => a.productIds), ...(demoInput ?? []).flatMap((d) => d.productIds)])]
  const named = usedIds.length === 0 ? [] : await db.select({ id: products.id, name: products.name }).from(products).where(inArray(products.id, usedIds))
  res.json({
    data: summarizeProductFit(named, [...byActivity.values()], demoInput),
    error: null,
    meta: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() },
  })
})
