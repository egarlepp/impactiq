import { Router } from 'express'
import { and, eq, gte, inArray, isNotNull, lte, sql, type SQL } from 'drizzle-orm'
import { format } from 'date-fns'
import { db } from '../../db/index.js'
import { activities, crmOpportunityCoverage } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { getStageOutcomeMap } from '../../services/crm/stageOutcomes.js'
import { fiscalPeriodOf, getFiscalConfig } from '../../services/config/fiscal.js'
import { demoCoverageCond } from '../../services/demo/ids.js'
import { coverageOwnerScope } from '../../services/dashboards/coverageScope.js'
import { stageOutcomeOf } from '../../../shared/stageOutcomes.js'
import { summarizeSeWinRate, type WinRateDeal } from '../../../shared/seWinRate.js'
import { acvRangeCond, parseAcvRanges, parseMemberIds, parseWeekShift, resolveTeamScope, windowFor } from './shared.js'

export const seWinRateDashRoutes = Router()

// GET /api/dashboards/se-win-rate?teamId=&weeks=&start=&end=&userIds=&stages=&forecast=&acv=
// SE Engagement and Win Rate (v1.602.0, src/shared/seWinRate.ts): the deals
// in the pipeline snapshot that closed Won or Lost in the date range (always
// by close date), split by whether the scope's teams have a submitted
// activity on them dated on or before the close date. Cancelled and Duplicate
// deals are in neither group (Admin → Sales Stages). Whose deals follows
// coverageOwnerScope(), as on Pipeline Coverage Gaps. Team level only: no
// deal, rep or person is named and no record id is sent. Reads Postgres only:
// no CRM, calendar or AI call.
seWinRateDashRoutes.get('/se-win-rate', requireDashboardAccess('seWinRate'), async (req, res) => {
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const teamIds = (await resolveTeamScope(req, teamId)) ?? []
  if (teamIds.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }

  const weeksBack = Number(req.query['weeks'] ?? 26)
  const { rangeStart, rangeEnd } = windowFor(req, Number.isFinite(weeksBack) ? weeksBack : 26, parseWeekShift(req.query['weekShift']))
  const { scope, owns } = await coverageOwnerScope(teamIds, parseMemberIds(req.query['userIds']))

  const list = (v: unknown): string[] => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : [])
  const stages = list(req.query['stages'])
  const forecast = list(req.query['forecast'])
  const acvCond = acvRangeCond(sql`coalesce(${crmOpportunityCoverage.totalAcv}, ${crmOpportunityCoverage.amount})`, parseAcvRanges(req.query['acv']))
  const demoCond = await demoCoverageCond(crmOpportunityCoverage.oppId, teamIds)
  const dealConds: SQL[] = [
    eq(crmOpportunityCoverage.isClosed, true),
    isNotNull(crmOpportunityCoverage.closeDate),
    gte(crmOpportunityCoverage.closeDate, format(rangeStart, 'yyyy-MM-dd')),
    lte(crmOpportunityCoverage.closeDate, format(rangeEnd, 'yyyy-MM-dd')),
    ...(stages.length > 0 ? [inArray(crmOpportunityCoverage.stageName, stages)] : []),
    ...(forecast.length > 0 ? [inArray(crmOpportunityCoverage.forecastCategory, forecast)] : []),
    ...(acvCond ? [acvCond] : []),
    ...(demoCond ? [demoCond] : []),
  ]

  const stageMap = await getStageOutcomeMap()
  const snapshot = await db
    .select({
      oppId: crmOpportunityCoverage.oppId, ownerId: crmOpportunityCoverage.ownerId, stage: crmOpportunityCoverage.stageName,
      closeDate: crmOpportunityCoverage.closeDate, amount: crmOpportunityCoverage.amount, totalAcv: crmOpportunityCoverage.totalAcv,
      isClosed: crmOpportunityCoverage.isClosed, isWon: crmOpportunityCoverage.isWon,
    })
    .from(crmOpportunityCoverage)
    .where(and(...dealConds))
  const closed = snapshot.flatMap((r) => {
    if (!owns(r.ownerId)) return []
    const outcome = stageOutcomeOf({ stage: r.stage, isClosed: r.isClosed, isWon: r.isWon }, stageMap)
    return outcome === 'won' || outcome === 'lost' ? [{ ...r, outcome }] : []
  })

  // SE effort per deal, up to the day it closed: work logged afterwards did not shape the result.
  const effort = closed.length === 0 ? [] : await db
    .select({
      oppId: activities.crmWhatId,
      hours: sql<string>`coalesce(sum(${activities.effortHours}), 0)`,
      n: sql<string>`count(*)`,
    })
    .from(activities)
    .innerJoin(crmOpportunityCoverage, eq(crmOpportunityCoverage.oppId, activities.crmWhatId))
    .where(and(
      ...dealConds,
      inArray(activities.teamId, teamIds),
      eq(activities.status, 'submitted'),
      eq(activities.isArchived, false),
      eq(activities.crmWhatType, 'Opportunity'),
      sql`${activities.startDatetime}::date <= ${crmOpportunityCoverage.closeDate}`,
    ))
    .groupBy(activities.crmWhatId)
  const effortOf = new Map(effort.map((e) => [e.oppId, { hours: Number(e.hours), activities: Number(e.n) }]))

  const fiscal = await getFiscalConfig()
  const deals: WinRateDeal[] = closed.map((r) => {
    // Noon keeps the day's own month whatever the server's timezone.
    const period = fiscalPeriodOf(new Date(`${r.closeDate!}T12:00:00`), fiscal)
    const e = effortOf.get(r.oppId)
    return {
      outcome: r.outcome, acv: Number(r.totalAcv ?? r.amount ?? 0),
      hours: e?.hours ?? 0, activities: e?.activities ?? 0,
      period: period.label, periodOrder: period.year * 10 + period.quarter,
    }
  })
  res.json({
    data: summarizeSeWinRate(deals, scope),
    error: null,
    meta: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() },
  })
})
