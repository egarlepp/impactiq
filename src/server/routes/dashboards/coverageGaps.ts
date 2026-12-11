import { Router } from 'express'
import { and, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm'
import { format } from 'date-fns'
import { db } from '../../db/index.js'
import { activities, crmOpportunityCoverage } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { getStageOutcomeMap } from '../../services/crm/stageOutcomes.js'
import { demoCoverageCond } from '../../services/demo/ids.js'
import { coverageOwnerScope } from '../../services/dashboards/coverageScope.js'
import { stageOutcomeOf } from '../../../shared/stageOutcomes.js'
import { summarizeCoverageGaps, type CoverageDeal } from '../../../shared/coverageGaps.js'
import { acvRangeCond, parseAcvRanges, parseMemberIds, resolveTeamScope } from './shared.js'

export const coverageGapsDashRoutes = Router()

// GET /api/dashboards/coverage-gaps?teamId=&userIds=&stages=&forecast=&acv=
// Pipeline Coverage Gaps (v1.601.0, src/shared/coverageGaps.ts): the open
// deals in the pipeline snapshot with no submitted activity from the scope's
// teams, the ones with none for 30 days, and how long deals waited for their
// first one. The deals are those owned by the reps the scope's people cover
// (Sales Team Alignment); with no alignment set up at all it is every open
// deal, and the answer says which (`scope`). Picking people narrows the reps,
// never whose activity counts. Sales Stage, Forecast and ACV Range narrow the
// deals as on Attach Rate. No date range. The deal's name and its rep are
// sent, the record id never is, and no ImpactIQ user is named. Reads Postgres
// only: no CRM, calendar or AI call.
coverageGapsDashRoutes.get('/coverage-gaps', requireDashboardAccess('coverageGaps'), async (req, res) => {
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const teamIds = (await resolveTeamScope(req, teamId)) ?? []
  if (teamIds.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }

  const { scope, owns } = await coverageOwnerScope(teamIds, parseMemberIds(req.query['userIds']))

  const list = (v: unknown): string[] => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : [])
  const stages = list(req.query['stages'])
  const forecast = list(req.query['forecast'])
  const acvCond = acvRangeCond(sql`coalesce(${crmOpportunityCoverage.totalAcv}, ${crmOpportunityCoverage.amount})`, parseAcvRanges(req.query['acv']))
  const filters: SQL[] = [
    ...(stages.length > 0 ? [inArray(crmOpportunityCoverage.stageName, stages)] : []),
    ...(forecast.length > 0 ? [inArray(crmOpportunityCoverage.forecastCategory, forecast)] : []),
    ...(acvCond ? [acvCond] : []),
  ]

  const stageMap = await getStageOutcomeMap()
  const demoCond = await demoCoverageCond(crmOpportunityCoverage.oppId, teamIds)
  const snapshot = await db
    .select({
      oppId: crmOpportunityCoverage.oppId, name: crmOpportunityCoverage.oppName, ownerId: crmOpportunityCoverage.ownerId,
      owner: crmOpportunityCoverage.ownerName, stage: crmOpportunityCoverage.stageName, closeDate: crmOpportunityCoverage.closeDate,
      createdDate: crmOpportunityCoverage.createdDate, amount: crmOpportunityCoverage.amount, totalAcv: crmOpportunityCoverage.totalAcv,
      isClosed: crmOpportunityCoverage.isClosed, isWon: crmOpportunityCoverage.isWon, snapshotAt: crmOpportunityCoverage.snapshotAt,
    })
    .from(crmOpportunityCoverage)
    .where(and(eq(crmOpportunityCoverage.isClosed, false), ...filters, ...(demoCond ? [demoCond] : [])))
  // Open under Admin → Sales Stages too: a stage set to Won, Lost, Cancelled or
  // Duplicate there is not pipeline, whatever the CRM's closed flag says.
  const open = snapshot.filter((r) => (
    owns(r.ownerId)
    && stageOutcomeOf({ stage: r.stage, isClosed: r.isClosed, isWon: r.isWon }, stageMap) === 'pipeline'))

  // First and latest submitted activity per Opportunity, from anyone in the scope's teams.
  const touches = open.length === 0 ? [] : await db
    .select({
      oppId: activities.crmWhatId,
      first: sql<string>`to_char(min(${activities.startDatetime}), 'YYYY-MM-DD')`,
      last: sql<string>`to_char(max(${activities.startDatetime}), 'YYYY-MM-DD')`,
    })
    .from(activities)
    .where(and(
      inArray(activities.teamId, teamIds),
      eq(activities.status, 'submitted'),
      eq(activities.isArchived, false),
      eq(activities.crmWhatType, 'Opportunity'),
      isNotNull(activities.crmWhatId),
    ))
    .groupBy(activities.crmWhatId)
  const touchOf = new Map(touches.map((t) => [t.oppId, t]))

  let asOf: Date | null = null
  for (const r of snapshot) if (!asOf || r.snapshotAt > asOf) asOf = r.snapshotAt
  const deals: CoverageDeal[] = open.map((r) => {
    const touch = touchOf.get(r.oppId)
    return {
      name: r.name ?? '', owner: r.owner, stage: r.stage, closeDate: r.closeDate, createdDate: r.createdDate,
      acv: Number(r.totalAcv ?? r.amount ?? 0),
      firstTouch: touch?.first ?? null, lastTouch: touch?.last ?? null,
    }
  })
  res.json({
    data: summarizeCoverageGaps(deals, format(new Date(), 'yyyy-MM-dd'), { scope, asOf: asOf ? asOf.toISOString() : null }),
    error: null,
    meta: {},
  })
})
