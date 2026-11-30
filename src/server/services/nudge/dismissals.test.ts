// v1.482.3: a nudge rule gets one notification row per day it fires. Mark
// read, Snooze and close-out act on the rule, so they must clear every copy,
// and a new day's row must supersede the rule's older unread copies.
// Otherwise the toast's checkmark only hid the newest copy and the previous
// day's identical reminder took its place. pglite-backed.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import type { TestDb } from '../../db/testDb.js'

let testDb: TestDb
vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('./slack.js', async () => {
  const actual = await vi.importActual<typeof import('./slack.js')>('./slack.js')
  return { ...actual, deliverSlackNudge: vi.fn(async () => ({ ok: false, url: null })) }
})

let schema: typeof import('../../../../drizzle/schema.js')
let dismissals: typeof import('./dismissals.js')
let syncNudgeNotifications: typeof import('./sync.js')['syncNudgeNotifications']

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  dismissals = await import('./dismissals.js')
  ;({ syncNudgeNotifications } = await import('./sync.js'))
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
})

const today = () => new Date().toISOString().slice(0, 10)

async function setup() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const [user] = await testDb.insert(schema.users).values({
    oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: 'U',
  }).returning()
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: user!.id, role: 'contributor' })
  const [rule] = await testDb.insert(schema.nudgeRules).values({
    teamId: team!.id, name: 'Nothing logged', triggerType: 'no_activity_days', triggerConfig: { days: 5 }, messageTemplate: 'Log something',
  }).returning()
  await testDb.insert(schema.nudgeRuleTeams).values({ nudgeRuleId: rule!.id, teamId: team!.id })
  const [other] = await testDb.insert(schema.nudgeRules).values({
    teamId: team!.id, name: 'Other', triggerType: 'no_activity_days', triggerConfig: { days: 5 }, messageTemplate: 'Other',
  }).returning()
  // Three unread copies of the rule (two earlier days and today) plus an
  // unrelated rule's row that must be left alone.
  for (const day of ['2026-11-27', '2026-11-28', today()]) {
    await testDb.insert(schema.notifications).values({ userId: user!.id, teamId: team!.id, kind: 'nudge', message: 'Log something', dedupeKey: `nudge:${rule!.id}:${day}`, isRead: false })
  }
  await testDb.insert(schema.notifications).values({ userId: user!.id, teamId: team!.id, kind: 'nudge', message: 'Other', dedupeKey: `nudge:${other!.id}:${today()}`, isRead: false })
  return { team: team!, user: user!, rule: rule!, other: other! }
}

async function rowsFor(userId: string) {
  return testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, userId))
}

describe('nudge dismissals cover every copy of the rule', () => {
  it('Mark read marks all of the rule\'s rows read and leaves other rules unread', async () => {
    const { user, rule, other } = await setup()
    await dismissals.muteNudgeRuleUntilNextUtcMidnight(user.id, rule.id)
    const rows = await rowsFor(user.id)
    expect(rows.filter((r) => r.dedupeKey!.includes(rule.id)).every((r) => r.isRead)).toBe(true)
    expect(rows.find((r) => r.dedupeKey!.includes(other.id))!.isRead).toBe(false)
  })

  it('Snooze and close-out remove all of the rule\'s rows', async () => {
    const a = await setup()
    await dismissals.snoozeNudgeRuleForDays(a.user.id, a.rule.id, 7)
    expect((await rowsFor(a.user.id)).map((r) => r.dedupeKey)).toEqual([`nudge:${a.other.id}:${today()}`])

    const b = await setup()
    await dismissals.closeOutNudgeRuleForever(b.user.id, b.rule.id)
    expect((await rowsFor(b.user.id)).map((r) => r.dedupeKey)).toEqual([`nudge:${b.other.id}:${today()}`])
  })

  it('a new day\'s row marks the rule\'s older unread copies read', async () => {
    const { team, user, rule } = await setup()
    // Drop today's copies so the sync inserts a fresh one.
    await testDb.delete(schema.notifications).where(eq(schema.notifications.userId, user.id))
    await testDb.insert(schema.notifications).values({ userId: user.id, teamId: team.id, kind: 'nudge', message: 'Log something', dedupeKey: `nudge:${rule.id}:2026-11-27`, isRead: false })
    const r = await syncNudgeNotifications(user.id, team.id)
    expect(r.delivered).toBeGreaterThanOrEqual(1)
    const rows = (await rowsFor(user.id)).filter((x) => x.dedupeKey!.includes(rule.id))
    expect(rows.find((x) => x.dedupeKey!.endsWith('2026-11-27'))!.isRead).toBe(true)
    expect(rows.find((x) => x.dedupeKey!.endsWith(today()))!.isRead).toBe(false)
  })
})
