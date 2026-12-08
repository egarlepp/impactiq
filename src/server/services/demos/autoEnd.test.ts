// A demo run paused for more than 6 hours ends on its own (v1.552.0) when the
// limit runs out, with those hours counted as paused and the run marked
// auto-ended (v1.558.0), plus an Audit Log row with no actor. A live run 2 hours
// past its meeting's end ends too, and any automatic end counts at most the
// meeting's length as presented (v1.565.0). Against pglite.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
const ids = { user: '', team: '' }
const now = new Date('2026-12-07T20:00:00Z')
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000)

async function demo(values: { pausedAt?: Date | null; endedAt?: Date | null; startedAt?: Date | null; scheduledStart?: Date | null; meetingMinutes?: number | null }) {
  const [row] = await testDb.insert(schema.demos).values({
    userId: ids.user, teamId: ids.team, title: 'Initech', status: 'in_progress',
    // By default the meeting is still on (it started 30 minutes ago), so only the pause limit can apply.
    scheduledStart: values.scheduledStart === undefined ? hoursAgo(0.5) : values.scheduledStart, meetingMinutes: values.meetingMinutes ?? null,
    runStartedAt: values.startedAt === undefined ? hoursAgo(9) : values.startedAt,
    runEndedAt: values.endedAt ?? null, runPausedAt: values.pausedAt ?? null, runPausedSeconds: 120,
  }).returning()
  return row!.id
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  ids.team = team!.id
  const [user] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'auto.end@example.com', displayName: 'Auto End' }).returning()
  ids.user = user!.id
})

describe('endLongPausedRuns', () => {
  it('ends only runs paused more than 6 hours, when the limit ran out, and audits each with no actor', async () => {
    const { setDemosSettings } = await import('./settings.js')
    const { endLongPausedRuns } = await import('./autoEnd.js')
    await setDemosSettings({ enabled: true })
    const old = await demo({ pausedAt: hoursAgo(7) })
    const recent = await demo({ pausedAt: hoursAgo(5) })
    const live = await demo({})
    const done = await demo({ pausedAt: null, endedAt: hoursAgo(8) })

    expect(await endLongPausedRuns({ now })).toEqual({ ended: 1, paused: 1, overran: 0 })
    const rows = new Map((await testDb.select().from(schema.demos)).map((r) => [r.id, r]))
    // Presented 2 hours less 2 minutes before the pause: counted as the meeting's 60 minutes (no length set).
    expect(rows.get(old)).toMatchObject({ runEndedAt: hoursAgo(1), runPausedAt: null, runPausedSeconds: 120 + 6 * 3600, runAutoEnded: true, runAutoEndReason: 'paused', runPresentedSeconds: 3600, status: 'in_progress' })
    expect(rows.get(recent)!.runAutoEnded).toBe(false)
    expect(rows.get(recent)!.runEndedAt).toBeNull()
    expect(rows.get(live)!.runEndedAt).toBeNull()
    expect(rows.get(done)!.runEndedAt).toEqual(hoursAgo(8))

    const audits = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'demo.run.auto_ended'))
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ actorUserId: null, targetType: 'demo', targetId: old })
    expect(audits[0]!.meta).toMatchObject({ reason: 'paused_too_long', pausedAt: hoursAgo(7).toISOString(), endedAt: hoursAgo(1).toISOString(), pausedHours: 7, limitHours: 6, presentedSeconds: 3600, ownerUserId: ids.user })
    const runs = await testDb.select().from(schema.jobRuns).where(eq(schema.jobRuns.jobKey, 'demo_run_auto_end'))
    expect(runs.map((r) => r.status)).toEqual(['ok'])

    // Nothing left to end: no run row, no audit row.
    expect(await endLongPausedRuns({ now })).toBeNull()
    expect(await testDb.select().from(schema.jobRuns).where(eq(schema.jobRuns.jobKey, 'demo_run_auto_end'))).toHaveLength(1)
  })

  it('ends live runs 2 hours past the meeting end, counting at most the meeting as presented', async () => {
    const { setDemosSettings } = await import('./settings.js')
    const { endLongPausedRuns } = await import('./autoEnd.js')
    await setDemosSettings({ enabled: true })
    await testDb.delete(schema.demos)
    // Meeting 5h ago for 30 minutes, run from then: ends 2h after the meeting (2.5h ago), counted as 30 minutes.
    const over = await demo({ startedAt: hoursAgo(5), scheduledStart: hoursAgo(5), meetingMinutes: 30 })
    // Meeting ended 1.5h ago: still inside the 2 hours.
    const inside = await demo({ startedAt: hoursAgo(2), scheduledStart: hoursAgo(2), meetingMinutes: 30 })
    // Started an hour after a meeting that was set for 4h ago: counted from the run's start, so still inside.
    const late = await demo({ startedAt: hoursAgo(2), scheduledStart: hoursAgo(4), meetingMinutes: 30 })
    // No meeting time: the run's start plus 60 minutes plus 2 hours (3h after a start 4h ago = 1h ago).
    const untimed = await demo({ startedAt: hoursAgo(4), scheduledStart: null })
    // A 3-hour meeting: not over yet.
    const short = await demo({ startedAt: hoursAgo(4), scheduledStart: hoursAgo(4), meetingMinutes: 180, pausedAt: null })
    // A paused run is left to the pause limit.
    const paused = await demo({ startedAt: hoursAgo(5), scheduledStart: hoursAgo(5), meetingMinutes: 30, pausedAt: hoursAgo(4) })

    expect(await endLongPausedRuns({ now })).toEqual({ ended: 2, paused: 0, overran: 2 })
    const rows = new Map((await testDb.select().from(schema.demos)).map((r) => [r.id, r]))
    expect(rows.get(over)).toMatchObject({ runEndedAt: hoursAgo(2.5), runPausedSeconds: 120, runAutoEnded: true, runAutoEndReason: 'overran', runPresentedSeconds: 1800 })
    expect(rows.get(untimed)).toMatchObject({ runEndedAt: hoursAgo(1), runAutoEndReason: 'overran', runPresentedSeconds: 3600 })
    for (const id of [inside, late, short, paused]) expect(rows.get(id)!.runEndedAt).toBeNull()

    // Later on the 3-hour meeting's run ends 2h after it (5h after the start), counted as 3 hours.
    const later = new Date(now.getTime() + 1.5 * 3_600_000)
    expect(await endLongPausedRuns({ now: later })).toMatchObject({ overran: 3 })
    const [s] = await testDb.select().from(schema.demos).where(eq(schema.demos.id, short))
    expect(s).toMatchObject({ runEndedAt: new Date(hoursAgo(4).getTime() + 5 * 3_600_000), runPresentedSeconds: 3 * 3600 })

    const audits = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.targetId, over))
    expect(audits[0]).toMatchObject({ action: 'demo.run.auto_ended', actorUserId: null })
    expect(audits[0]!.meta).toMatchObject({ reason: 'live_past_meeting_end', meetingMinutes: 30, endedAt: hoursAgo(2.5).toISOString(), limitHours: 2, clockSeconds: 2.5 * 3600 - 120, presentedSeconds: 1800 })
  })

  it('does nothing while Demos is off', async () => {
    const { setDemosSettings } = await import('./settings.js')
    const { endLongPausedRuns } = await import('./autoEnd.js')
    await setDemosSettings({ enabled: false })
    const id = await demo({ pausedAt: hoursAgo(10) })
    expect(await endLongPausedRuns({ now })).toBeNull()
    const [row] = await testDb.select().from(schema.demos).where(eq(schema.demos.id, id))
    expect(row!.runEndedAt).toBeNull()
  })
})
