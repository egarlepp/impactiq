import { Router } from 'express'
import { and, eq, exists, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, activityGongCalls, demoProducts, demoTranscripts, demos, users } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { demosAccess } from '../../services/demos/access.js'
import { gongReadinessForTeam } from '../../services/gong/demo.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'
import { demoWasHeld } from '../../../shared/demoDashboard.js'
import { demoTranscriptReminder } from '../../../shared/demoTranscript.js'
import { FOLLOW_THROUGH_LOOKBACK_DAYS, type FollowThroughData, type FollowThroughItem } from '../../../shared/demoFollowThrough.js'
import { parseMemberIds, parseProductIds, resolveTeamScope } from './shared.js'

export const demoFollowThroughDashRoutes = Router()

// GET /api/dashboards/demo-follow-through?teamId=&userIds=&productIds=
// Demo Follow-Through (v1.598.0, src/shared/demoFollowThrough.ts): what is
// still open after the demos of the teams in scope. No date window: an item is
// open now or it is not; demos older than FOLLOW_THROUGH_LOOKBACK_DAYS are
// left out. A row names the presenter only for a leader of the demo's team and
// for the presenter. A missing transcript is the presenter's own card on the
// demo, so it is reported only to them and to the team's leaders, and as a
// yes/no: nothing of a transcript is read. Reads Postgres only: no CRM,
// calendar, transcript provider or AI call.
demoFollowThroughDashRoutes.get('/demo-follow-through', requireDemosEnabled, requireDashboardAccess('demoFollowThrough'), async (req, res) => {
  const callerId = req.user!.id
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const teamIds = (await resolveTeamScope(req, teamId)) ?? []
  if (teamIds.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }

  const memberIds = parseMemberIds(req.query['userIds'])
  const productIds = parseProductIds(req.query['productIds'])
  const since = new Date(Date.now() - FOLLOW_THROUGH_LOOKBACK_DAYS * 86_400_000)
  const at = sql`coalesce(${demos.runStartedAt}, ${demos.scheduledStart}, ${demos.createdAt})`

  const rows = await db
    .select({
      id: demos.id, ownerId: demos.userId, ownerName: users.displayName, teamId: demos.teamId, title: demos.title,
      status: demos.status, disposition: demos.disposition, activityId: demos.activityId,
      scheduledStart: demos.scheduledStart, meetingMinutes: demos.meetingMinutes,
      runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt,
      followUps: demos.followUps,
    })
    .from(demos)
    .innerJoin(users, eq(users.id, demos.userId))
    .where(and(
      inArray(demos.teamId, teamIds),
      ne(demos.status, 'abandoned'),
      // No Date in a raw sql template (CLAUDE.md §18): ISO text cast to timestamptz.
      sql`${at} >= ${since.toISOString()}::timestamptz`,
      ...(memberIds.length > 0 ? [inArray(demos.userId, memberIds)] : []),
      ...(productIds.length > 0
        ? [exists(db.select({ one: sql`1` }).from(demoProducts).where(and(eq(demoProducts.demoId, demos.id), inArray(demoProducts.productId, productIds))))]
        : []),
    ))

  const access = await demosAccess(callerId)
  const leads = (id: string): boolean => access.leads === 'all' || access.leads.includes(id)
  const iso = (d: Date | null): string | null => (d ? d.toISOString() : null)

  // Held demos whose missing transcript this caller may be told about.
  const transcriptRows = rows.filter((r) =>
    (r.ownerId === callerId || leads(r.teamId))
    && demoWasHeld({ status: r.status, disposition: r.disposition, runEndedAt: iso(r.runEndedAt) }))
  const attached = new Set<string>()
  if (transcriptRows.length > 0) {
    const kept = await db.select({ demoId: demoTranscripts.demoId }).from(demoTranscripts)
      .where(inArray(demoTranscripts.demoId, transcriptRows.map((r) => r.id)))
    for (const k of kept) attached.add(k.demoId)
    // Calls linked to the demo's own activity count too (demoHasTranscript()): the
    // presenter's own activity, on a team whose transcript provider is ready.
    const ready = new Map<string, boolean>()
    for (const id of new Set(transcriptRows.map((r) => r.teamId))) ready.set(id, (await gongReadinessForTeam(id)).ready)
    const withActivity = transcriptRows.filter((r) => r.activityId && !attached.has(r.id) && ready.get(r.teamId))
    if (withActivity.length > 0) {
      const activityIds = withActivity.map((r) => r.activityId!)
      const owners = await db.select({ id: activities.id, userId: activities.userId }).from(activities).where(inArray(activities.id, activityIds))
      const ownerOf = new Map(owners.map((o) => [o.id, o.userId]))
      const linked = await db.selectDistinct({ activityId: activityGongCalls.activityId }).from(activityGongCalls)
        .where(inArray(activityGongCalls.activityId, activityIds))
      const hasCall = new Set(linked.map((l) => l.activityId))
      for (const r of withActivity) if (ownerOf.get(r.activityId!) === r.ownerId && hasCall.has(r.activityId!)) attached.add(r.id)
    }
  }
  const mayTellTranscript = new Set(transcriptRows.map((r) => r.id))

  const now = new Date()
  const items: FollowThroughItem[] = []
  const followUps = { total: 0, done: 0 }
  for (const r of rows) {
    const isOwner = r.ownerId === callerId
    const base = {
      demoId: r.id, demoTitle: r.title, demoAt: iso(r.runStartedAt ?? r.scheduledStart),
      ownerName: isOwner || leads(r.teamId) ? (r.ownerName ?? null) : null, isOwner,
    }
    for (const f of r.followUps ?? []) {
      followUps.total += 1
      if (f.done) { followUps.done += 1; continue }
      items.push({ ...base, kind: 'follow_up', text: f.text, icon: f.icon ?? null, iconColor: f.iconColor ?? null, due: f.due ?? null })
    }
    const timed = { status: r.status, scheduledStart: iso(r.scheduledStart), meetingMinutes: r.meetingMinutes, runStartedAt: iso(r.runStartedAt), runEndedAt: iso(r.runEndedAt) }
    if (demoNeedsReview(timed, now)) items.push({ ...base, kind: 'needs_review', text: null, icon: null, iconColor: null, due: null })
    if (mayTellTranscript.has(r.id) && demoTranscriptReminder({ runEndedAt: timed.runEndedAt, disposition: r.disposition }, attached.has(r.id))) {
      items.push({ ...base, kind: 'no_transcript', text: null, icon: null, iconColor: null, due: null })
    }
  }

  const data: FollowThroughData = { items, followUps, transcripts: mayTellTranscript.size > 0 || access.leads === 'all' || teamIds.some(leads) }
  res.json({ data, error: null, meta: {} })
})
