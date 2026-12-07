// A demo run paused for more than 6 hours ends on its own (v1.552.0) when the
// limit runs out, with those hours counted as paused and the run marked
// auto-ended (v1.558.0), plus an Audit Log row with no actor. Against pglite.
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

async function demo(values: { pausedAt?: Date | null; endedAt?: Date | null; startedAt?: Date | null }) {
  const [row] = await testDb.insert(schema.demos).values({
    userId: ids.user, teamId: ids.team, title: 'Initech', status: 'in_progress',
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

    expect(await endLongPausedRuns({ now })).toEqual({ ended: 1 })
    const rows = new Map((await testDb.select().from(schema.demos)).map((r) => [r.id, r]))
    expect(rows.get(old)).toMatchObject({ runEndedAt: hoursAgo(1), runPausedAt: null, runPausedSeconds: 120 + 6 * 3600, runAutoEnded: true, status: 'in_progress' })
    expect(rows.get(recent)!.runAutoEnded).toBe(false)
    expect(rows.get(recent)!.runEndedAt).toBeNull()
    expect(rows.get(live)!.runEndedAt).toBeNull()
    expect(rows.get(done)!.runEndedAt).toEqual(hoursAgo(8))

    const audits = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'demo.run.auto_ended'))
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ actorUserId: null, targetType: 'demo', targetId: old })
    expect(audits[0]!.meta).toMatchObject({ reason: 'paused_too_long', pausedAt: hoursAgo(7).toISOString(), endedAt: hoursAgo(1).toISOString(), pausedHours: 7, limitHours: 6, ownerUserId: ids.user })
    const runs = await testDb.select().from(schema.jobRuns).where(eq(schema.jobRuns.jobKey, 'demo_run_auto_end'))
    expect(runs.map((r) => r.status)).toEqual(['ok'])

    // Nothing left to end: no run row, no audit row.
    expect(await endLongPausedRuns({ now })).toBeNull()
    expect(await testDb.select().from(schema.jobRuns).where(eq(schema.jobRuns.jobKey, 'demo_run_auto_end'))).toHaveLength(1)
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
