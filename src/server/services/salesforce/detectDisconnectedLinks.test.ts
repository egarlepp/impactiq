// detect_disconnected_links (Salesforce) against pglite, with the Salesforce
// check mocked: v1.545.0 adds the record a demo keeps as its own snapshot to
// the What check, flags it from a successful check only, and skips Demo Data ids.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let existing = new Set<string>()
let failType: string | null = null
const asked: Array<{ type: string; ids: string[] }> = []
vi.mock('./client.js', async () => {
  const actual = await vi.importActual<typeof import('./client.js')>('./client.js')
  return { ...actual, getAdminSfConnection: async () => ({}) }
})
vi.mock('./referenceResolver.js', async () => {
  const actual = await vi.importActual<typeof import('./referenceResolver.js')>('./referenceResolver.js')
  return {
    ...actual,
    checkSfRecordsExist: async (_conn: unknown, type: string, ids: string[]) => {
      asked.push({ type, ids: [...ids] })
      if (type === failType) throw new Error('boom')
      return new Map(ids.map((id) => [id, existing.has(id)]))
    },
  }
})

let schema: typeof import('../../../../drizzle/schema.js')
let orm: typeof import('drizzle-orm')
let testDb: TestDb
let job: typeof import('./detectDisconnectedLinks.js')

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  orm = await import('drizzle-orm')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  job = await import('./detectDisconnectedLinks.js')
})

describe('detectDisconnectedLinks: demo snapshots', () => {
  it('checks a demo\'s snapshot with the activities, flags only what a successful check missed', async () => {
    const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
    const [user] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: 'U' }).returning()
    const mk = async (crmWhatId: string, crmWhatType: string) => (await testDb.insert(schema.demos)
      .values({ userId: user!.id, teamId: team!.id, title: 'D', crmWhatId, crmWhatType }).returning())[0]!
    const gone = await mk('006GONE000000001', 'Opportunity')
    const kept = await mk('006KEPT000000001', 'Opportunity')
    const failed = await mk('001FAIL000000001', 'Account')
    const sample = await mk('demo-opp-1', 'Opportunity')
    existing = new Set(['006KEPT000000001'])
    failType = 'Account'

    const result = await job.detectDisconnectedLinks({ source: 'manual' })
    expect(result.errors.filter((e) => !e.startsWith("crmWhatId_Account"))).toEqual([])
    expect(result.whatScanned).toBe(3)
    expect(result.whatDeletedFound).toBe(1)
    expect(asked.flatMap((a) => a.ids)).not.toContain('demo-opp-1')
    const demo = async (id: string) => (await testDb.select().from(schema.demos).where(orm.eq(schema.demos.id, id)))[0]!
    expect(await demo(gone.id)).toMatchObject({ crmWhatDeleted: true })
    expect(await demo(kept.id)).toMatchObject({ crmWhatDeleted: false })
    expect((await demo(kept.id)).crmDisconnectCheckedAt).not.toBeNull()
    expect(await demo(failed.id)).toMatchObject({ crmWhatDeleted: false, crmDisconnectCheckedAt: null })
    expect(await demo(sample.id)).toMatchObject({ crmDisconnectCheckedAt: null })
  })

  it('checks the Account behind a demo\'s Opportunity (v1.549.0), kept or through its activity', async () => {
    asked.length = 0
    failType = null
    const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
    const [user] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: 'U' }).returning()
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
    const [act] = await testDb.insert(schema.activities).values({
      userId: user!.id, teamId: team!.id, title: 'A', activityTypeId: type!.id, status: 'submitted',
      startDatetime: new Date('2026-10-20T15:00:00Z'), endDatetime: new Date('2026-10-20T16:00:00Z'), effortHours: '1.00',
      crmWhatType: 'Opportunity', crmWhatId: '006LIVE000000002', crmAccountId: '001GONE000000002',
    }).returning()
    const [kept] = await testDb.insert(schema.demos).values({
      userId: user!.id, teamId: team!.id, title: 'Kept',
      crmWhatType: 'Opportunity', crmWhatId: '006LIVE000000003', crmAccountId: '001LIVE000000003',
    }).returning()
    const [linked] = await testDb.insert(schema.demos).values({ userId: user!.id, teamId: team!.id, title: 'Linked', activityId: act!.id }).returning()
    existing = new Set(['006KEPT000000001', '006LIVE000000002', '006LIVE000000003', '001LIVE000000003'])

    await job.detectDisconnectedLinks({ source: 'manual' })
    const accounts = asked.filter((a) => a.type === 'Account').flatMap((a) => a.ids)
    expect(accounts).toEqual(expect.arrayContaining(['001GONE000000002', '001LIVE000000003']))
    const demo = async (id: string) => (await testDb.select().from(schema.demos).where(orm.eq(schema.demos.id, id)))[0]!
    expect(await demo(linked!.id)).toMatchObject({ crmAccountDeleted: true })
    expect(await demo(kept!.id)).toMatchObject({ crmAccountDeleted: false, crmWhatDeleted: false })
  })
})
