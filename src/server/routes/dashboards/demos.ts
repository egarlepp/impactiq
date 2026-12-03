import { Router } from 'express'
import { and, asc, eq, exists, inArray, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoAssessments, demoProducts, demos, products, users } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { demosAccess } from '../../services/demos/access.js'
import { leadsAssessmentTeam } from '../../services/aiAssessments/access.js'
import { summarizeDemoDashboard, type DemoDashboardRow } from '../../../shared/demoDashboard.js'
import { parseMemberIds, parseProductIds, parseWeekShift, resolveTeamScope, windowFor } from './shared.js'

export const demosDashRoutes = Router()

// GET /api/dashboards/demos?teamId=&weeks=&userIds=&productIds=
// The Demos dashboard (docs/demos.md, phase 7, v1.525.0): the demos of the
// teams in scope whose run, or else scheduled time, falls in the window. Needs
// Demos on and the dashboard.demos grant. The per-person table and the
// leaders' overall scores are for the teams the caller leads only (scores also
// need the Coaching tab's grant), and a caller never gets the score on a demo
// of their own. No AI, CRM or calendar
// call: it reads the demos table.
demosDashRoutes.get('/demos', requireDemosEnabled, requireDashboardAccess('demos'), async (req, res) => {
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
      id: demos.id, ownerId: demos.userId, ownerName: users.displayName, teamId: demos.teamId, status: demos.status,
      scheduledStart: demos.scheduledStart, meetingMinutes: demos.meetingMinutes,
      runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt, runPausedSeconds: demos.runPausedSeconds,
      outcome: demos.outcome, reviewedAt: demos.reviewedAt, subtypeName: demos.subtypeName, templateName: demos.templateName,
      leaderScore: demoAssessments.leaderScore,
    })
    .from(demos)
    .innerJoin(users, eq(users.id, demos.userId))
    .leftJoin(demoAssessments, eq(demoAssessments.demoId, demos.id))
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

  const refs = rows.length === 0 ? [] : await db
    .select({ demoId: demoProducts.demoId, id: products.id, name: products.name })
    .from(demoProducts)
    .innerJoin(products, eq(products.id, demoProducts.productId))
    .where(inArray(demoProducts.demoId, rows.map((r) => r.id)))
    .orderBy(asc(demoProducts.position))
  const byDemo = new Map<string, { id: string; name: string }[]>()
  for (const { demoId, ...ref } of refs) byDemo.set(demoId, [...(byDemo.get(demoId) ?? []), ref])

  const access = await demosAccess(callerId)
  const leads = (id: string): boolean => access.leads === 'all' || access.leads.includes(id)
  // The leader's overall score follows the Coaching tab's rule (leadsAssessmentTeam):
  // a leader of the team who holds the activities.ai_assessments grant.
  const scoreTeams = new Set<string>()
  for (const id of new Set(rows.map((r) => r.teamId))) {
    if (leads(id) && await leadsAssessmentTeam(callerId, id)) scoreTeams.add(id)
  }
  const iso = (d: Date | null): string | null => (d ? d.toISOString() : null)
  const data = summarizeDemoDashboard(rows.map((r): DemoDashboardRow => {
    const ledByCaller = leads(r.teamId)
    return {
      id: r.id, ownerId: r.ownerId, ownerName: r.ownerName ?? '—', status: r.status,
      scheduledStart: iso(r.scheduledStart), meetingMinutes: r.meetingMinutes,
      runStartedAt: iso(r.runStartedAt), runEndedAt: iso(r.runEndedAt), runPausedSeconds: r.runPausedSeconds,
      outcome: r.outcome, reviewedAt: iso(r.reviewedAt), subtypeName: r.subtypeName, fromTemplate: !!r.templateName,
      products: byDemo.get(r.id) ?? [],
      // Scores go to the team's leaders only, and never on the caller's own demo.
      leaderScore: scoreTeams.has(r.teamId) && r.ownerId !== callerId ? r.leaderScore : null,
      ledByCaller,
    }
  }))
  res.json({ data, error: null, meta: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() } })
})
