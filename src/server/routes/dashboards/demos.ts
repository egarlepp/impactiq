import { Router } from 'express'
import { cleanReviewPick } from '../../../shared/demoReview.js'
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, demoAssessments, demoProducts, demos, products, teams, users } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { demosAccess } from '../../services/demos/access.js'
import { leadsAssessmentTeam } from '../../services/aiAssessments/access.js'
import { summarizeDemoDashboard, type DemoDashboardRow } from '../../../shared/demoDashboard.js'
import { demoOrphanReasons, summarizeDemoOrphans, type DemoOrphanRow } from '../../../shared/demoOrphans.js'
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
      runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt, runPausedSeconds: demos.runPausedSeconds, runPresentedSeconds: demos.runPresentedSeconds,
      disposition: demos.disposition, assessment: demos.reviewAssessment, sentiment: demos.reviewSentiment, reviewedAt: demos.reviewedAt, subtypeName: demos.subtypeName, templateName: demos.templateName,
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
      runStartedAt: iso(r.runStartedAt), runEndedAt: iso(r.runEndedAt), runPausedSeconds: r.runPausedSeconds, runPresentedSeconds: r.runPresentedSeconds,
      disposition: r.disposition, assessmentCategory: cleanReviewPick(r.assessment)?.category ?? null, sentimentCategory: cleanReviewPick(r.sentiment)?.category ?? null,
      reviewedAt: iso(r.reviewedAt), subtypeName: r.subtypeName, fromTemplate: !!r.templateName,
      products: byDemo.get(r.id) ?? [],
      // Scores go to the team's leaders only, and never on the caller's own demo.
      leaderScore: scoreTeams.has(r.teamId) && r.ownerId !== callerId ? r.leaderScore : null,
      ledByCaller,
    }
  }))
  res.json({ data, error: null, meta: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() } })
})

// GET /api/dashboards/demos-orphaned?teamId=&userIds=
// Orphaned Demos (v1.545.0, src/shared/demoOrphans.ts): demos of the teams in
// scope whose activity was deleted and not replaced, or whose CRM record the
// nightly deleted-record check (detect_disconnected_links / hubspot_link_health)
// reports as gone. No date window: a demo is orphaned now or it isn't. The
// record comes from the demo's activity when the caller may read it (submitted,
// or their own), else from the demo's own snapshot; a draft activity of someone
// else's is never read. The deleted activity's title and the record id go to
// nobody but the demo's owner (the title) and nobody (the id).
demosDashRoutes.get('/demos-orphaned', requireDemosEnabled, requireDashboardAccess('demosOrphaned'), async (req, res) => {
  const callerId = req.user!.id
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const teamIds = (await resolveTeamScope(req, teamId)) ?? []
  if (teamIds.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }
  const memberIds = parseMemberIds(req.query['userIds'])

  const rows = await db
    .select({
      id: demos.id, title: demos.title, ownerId: demos.userId, ownerName: users.displayName, teamName: teams.name,
      status: demos.status, scheduledStart: demos.scheduledStart,
      activityId: demos.activityId, activityDeletedAt: demos.activityDeletedAt,
      deletedActivityTitle: demos.deletedActivityTitle, deletedActivityStart: demos.deletedActivityStart,
      snapshotType: demos.crmWhatType, snapshotId: demos.crmWhatId, snapshotName: demos.crmWhatName, snapshotDeleted: demos.crmWhatDeleted,
      snapshotAccountName: demos.crmAccountName, accountDeleted: demos.crmAccountDeleted,
      activityOwnerId: activities.userId, activityStatus: activities.status,
      activityType: activities.crmWhatType, activityWhatId: activities.crmWhatId, activityWhatName: activities.crmWhatName,
      activityWhatDeleted: activities.crmWhatDeleted, activityAccountName: activities.crmAccountName,
    })
    .from(demos)
    .innerJoin(users, eq(users.id, demos.userId))
    .innerJoin(teams, eq(teams.id, demos.teamId))
    .leftJoin(activities, eq(activities.id, demos.activityId))
    .where(and(
      inArray(demos.teamId, teamIds),
      ...(memberIds.length > 0 ? [inArray(demos.userId, memberIds)] : []),
      or(
        // v1.549.0: the Account behind the demo's Opportunity was deleted (demoOrphanReasons checks the record type).
        eq(demos.crmAccountDeleted, true),
        and(isNull(demos.activityId), or(isNotNull(demos.activityDeletedAt), eq(demos.crmWhatDeleted, true))),
        and(isNotNull(demos.activityId), or(
          eq(activities.crmWhatDeleted, true),
          and(isNull(activities.crmWhatId), eq(demos.crmWhatDeleted, true)),
        )),
      ),
    ))
    .orderBy(desc(sql`coalesce(${demos.scheduledStart}, ${demos.deletedActivityStart})`))

  const iso = (d: Date | null): string | null => (d ? d.toISOString() : null)
  const out: DemoOrphanRow[] = []
  for (const r of rows) {
    const isOwner = r.ownerId === callerId
    // CLAUDE.md §21: a leader dashboard never reads someone else's draft.
    const activityReadable = !!r.activityId && (r.activityStatus === 'submitted' || r.activityOwnerId === callerId)
    if (r.activityId && !activityReadable) continue
    const fromActivity = !!r.activityId && !!r.activityWhatId
    const reasons = demoOrphanReasons({
      activityId: r.activityId, activityDeletedAt: r.activityDeletedAt,
      activityWhatId: r.activityWhatId, activityWhatDeleted: r.activityWhatDeleted,
      snapshotWhatId: r.snapshotId, snapshotWhatDeleted: r.snapshotDeleted,
      readsOpportunity: (fromActivity ? r.activityType : r.snapshotType) === 'Opportunity',
      accountDeleted: r.accountDeleted,
    })
    if (reasons.length === 0) continue
    const record = fromActivity
      ? { type: r.activityType, name: r.activityWhatName, accountName: r.activityAccountName }
      : r.snapshotId ? { type: r.snapshotType, name: r.snapshotName, accountName: r.snapshotAccountName } : null
    out.push({
      id: r.id, title: r.title, ownerId: r.ownerId, ownerName: r.ownerName ?? '—', teamName: r.teamName, status: r.status,
      at: iso(r.scheduledStart ?? r.deletedActivityStart),
      reasons,
      deletedActivity: !r.activityId && r.activityDeletedAt
        ? { title: isOwner ? r.deletedActivityTitle : null, deletedAt: r.activityDeletedAt.toISOString() }
        : null,
      record,
      isOwner,
    })
  }
  res.json({ data: summarizeDemoOrphans(out), error: null, meta: { count: out.length } })
})
