import { Router } from 'express'
import { and, eq, exists, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoCompetitorCards, demoProducts, demoSteps, demoUseCases, demos, productTeams, products } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { cleanRunState } from '../../../shared/demoRun.js'
import { cleanDemoScript } from '../../../shared/demoScript.js'
import { summarizePlaybookUsage, type PlaybookRunInput } from '../../../shared/playbookUsage.js'
import { parseMemberIds, parseProductIds, parseWeekShift, resolveTeamScope, windowFor } from './shared.js'

export const playbookUsageDashRoutes = Router()

// GET /api/dashboards/playbook-usage?teamId=&weeks=&userIds=&productIds=
// Playbook Usage (v1.599.0, src/shared/playbookUsage.ts): how Playbooks
// content behaved in the demos of the teams in scope whose run, or else
// scheduled time, falls in the window. Content level only: the answer holds
// no person, no demo and no step note. It lists the approved use cases of the
// products those teams are on (and the ones for All products), so content
// nobody used shows as zeros. A step or use case deleted since is ignored.
// Reads Postgres only: no CRM, calendar or AI call.
playbookUsageDashRoutes.get('/playbook-usage', requireDemosEnabled, requireDashboardAccess('playbookUsage'), async (req, res) => {
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const teamIds = (await resolveTeamScope(req, teamId)) ?? []
  if (teamIds.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }

  const weeksBack = Number(req.query['weeks'] ?? 12)
  const { rangeStart, rangeEnd } = windowFor(req, Number.isFinite(weeksBack) ? weeksBack : 12, parseWeekShift(req.query['weekShift']))
  const memberIds = parseMemberIds(req.query['userIds'])
  const productIds = parseProductIds(req.query['productIds'])
  const at = sql`coalesce(${demos.runStartedAt}, ${demos.scheduledStart})`

  const rows = await db
    .select({ runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt, runState: demos.runState, script: demos.script })
    .from(demos)
    .where(and(
      inArray(demos.teamId, teamIds),
      ne(demos.status, 'abandoned'),
      // No Date in a raw sql template (CLAUDE.md §18): ISO text cast to timestamptz.
      sql`${at} >= ${rangeStart.toISOString()}::timestamptz`,
      sql`${at} <= ${rangeEnd.toISOString()}::timestamptz`,
      ...(memberIds.length > 0 ? [inArray(demos.userId, memberIds)] : []),
      ...(productIds.length > 0
        ? [exists(db.select({ one: sql`1` }).from(demoProducts).where(and(eq(demoProducts.demoId, demos.id), inArray(demoProducts.productId, productIds))))]
        : []),
    ))

  // The content in scope: the products the teams are on (narrowed by the Products filter), and All products.
  const teamProducts = await db.selectDistinct({ id: productTeams.productId }).from(productTeams).where(inArray(productTeams.teamId, teamIds))
  const scopeProducts = teamProducts.map((p) => p.id).filter((id) => productIds.length === 0 || productIds.includes(id))
  const inScope = <C extends typeof demoSteps.productId | typeof demoUseCases.productId>(col: C) => (
    scopeProducts.length > 0 ? or(isNull(col), inArray(col, scopeProducts)) : isNull(col))

  const useCases = await db
    .select({ id: demoUseCases.id, title: demoUseCases.title, productName: products.name })
    .from(demoUseCases)
    .leftJoin(products, eq(products.id, demoUseCases.productId))
    .where(and(isNotNull(demoUseCases.approvedAt), inScope(demoUseCases.productId)))
  const steps = await db
    .select({ id: demoSteps.id, title: demoSteps.title, useCaseId: demoSteps.useCaseId, plannedMinutes: demoSteps.durationMinutes })
    .from(demoSteps)
    .where(inScope(demoSteps.productId))
  // Competitors by the cards the runs flagged, whatever product each card is for.
  const states = rows.map((r) => cleanRunState(r.runState))
  const cardIds = [...new Set(states.flatMap((s) => s.competitorIds))]
  const cards = cardIds.length === 0 ? [] : await db
    .select({ id: demoCompetitorCards.id, name: demoCompetitorCards.competitor })
    .from(demoCompetitorCards)
    .where(inArray(demoCompetitorCards.id, cardIds))
  const competitorName = new Map(cards.map((c) => [c.id, c.name]))

  const runs = rows.map((r, i): PlaybookRunInput => {
    const state = states[i]!
    return {
      scriptUseCaseIds: cleanDemoScript(r.script).map((s) => s.useCaseId),
      ran: !!r.runStartedAt && !!r.runEndedAt,
      stepSeconds: state.stepSeconds,
      skippedStepIds: state.skippedStepIds,
      competitors: state.competitorIds.flatMap((id) => { const n = competitorName.get(id); return n ? [n] : [] }),
    }
  })
  res.json({ data: summarizePlaybookUsage(runs, steps, useCases), error: null, meta: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() } })
})
