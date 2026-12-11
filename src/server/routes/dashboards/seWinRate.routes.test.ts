// SE Engagement and Win Rate dashboard (routes/dashboards/seWinRate.ts,
// v1.602.0) against pglite: deals closed in the range split by the team's
// submitted activity up to the close date; drafts, later activity and other
// teams' activity do not count; open, Cancelled, out-of-range and unaligned
// deals are left out; nothing that names a deal, rep or person is sent; a
// contributor is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { format } from 'date-fns'
import type { TestDb } from '../../db/testDb.js'
import type { SeWinRate } from '../../../shared/seWinRate.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

// Admin → Sales Stages with one stage set: a deal closed as Cancelled is in neither group.
vi.mock('../../services/crm/stageOutcomes.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/crm/stageOutcomes.js')>('../../services/crm/stageOutcomes.js')
  const { stageKey } = await import('../../../shared/stageOutcomes.js')
  return { ...actual, getStageOutcomeMap: async () => ({ [stageKey('Cancelled')]: 'cancelled' as const }) }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function get(query: string) {
  const res = await fetch(`${base}/api/dashboards/se-win-rate?${query}`)
  return { status: res.status, json: await res.json() as { data: SeWinRate | null; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { seWinRateDashRoutes } = await import('./seWinRate.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', seWinRateDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

const DAY = 86_400_000
const day = (offset: number) => format(new Date(Date.now() + offset * DAY), 'yyyy-MM-dd')
const oppId = () => `006${crypto.randomUUID().slice(0, 12)}`

async function seed() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const mkUser = async (name: string, role: 'contributor' | 'leader', teamId = team!.id) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId, userId: u!.id, role })
    return u!
  }
  const ann = await mkUser('Ann Engineer', 'contributor')
  const lee = await mkUser('Lee', 'leader')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const rep = async (name: string, coveredBy: { id: string } | null) => {
    const id = `005${crypto.randomUUID().slice(0, 12)}`
    await testDb.insert(schema.crmUsers).values({ id, name })
    if (coveredBy) await testDb.insert(schema.crmUserAlignments).values({ userId: coveredBy.id, crmUserId: id, role: 'owner' })
    return { id, name }
  }
  const deal = async (owner: { id: string; name: string }, won: boolean, acv: string, extra: Partial<typeof schema.crmOpportunityCoverage.$inferInsert> = {}) => {
    const id = oppId()
    await testDb.insert(schema.crmOpportunityCoverage).values({
      oppId: id, oppName: `Secret deal ${id}`, ownerId: owner.id, ownerName: owner.name, stageName: won ? 'Closed Won' : 'Closed Lost',
      isClosed: true, isWon: won, createdDate: day(-90), closeDate: day(-10), totalAcv: acv, ...extra,
    })
    return id
  }
  const touch = async (opp: string, daysAgo: number, hours: string, extra: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const start = new Date(Date.now() - daysAgo * DAY)
    await testDb.insert(schema.activities).values({
      userId: ann.id, teamId: team!.id, title: 'Call', activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: hours,
      crmWhatType: 'Opportunity', crmWhatId: opp, crmWhatName: 'Deal', ...extra,
    })
  }
  return { team: team!, ann, lee, mkUser, rep, deal, touch }
}

describe('SE Engagement and Win Rate dashboard', () => {
  it('splits the closed deals of the reps the team covers by SE activity before the close', async () => {
    const { team, ann, lee, mkUser, rep, deal, touch } = await seed()
    const rita = await rep('Rita Rep', ann)
    const stranger = await rep('Other Rep', null)

    const wonWorked = await deal(rita, true, '1000')
    const lostWorked = await deal(rita, false, '400')
    const wonAlone = await deal(rita, true, '50')
    const lostAlone = await deal(rita, false, '70')
    const lateOnly = await deal(rita, false, '90')
    const draftOnly = await deal(rita, false, '30')
    const elsewhere = await deal(rita, true, '20')
    await deal(rita, false, '5000', { stageName: 'Cancelled' })
    await deal(rita, true, '6000', { closeDate: day(-400) })
    await deal(rita, false, '7000', { isClosed: false, stageName: 'Proposal' })
    const unaligned = await deal(stranger, true, '8000')

    await touch(wonWorked, 40, '6')
    await touch(wonWorked, 20, '6.5')
    await touch(lostWorked, 30, '3')
    // Logged after the deal closed: it did not shape the result.
    await touch(lateOnly, 2, '4')
    await touch(draftOnly, 30, '9', { status: 'draft' })
    await touch(unaligned, 30, '2')
    const [other] = await testDb.insert(schema.teams).values({ name: 'O', slug: `o-${crypto.randomUUID()}` }).returning()
    const zed = await mkUser('Zed', 'contributor', other!.id)
    const [otherType] = await testDb.insert(schema.teamActivityTypes).values({ teamId: other!.id, name: 'Demo', sortOrder: 1 }).returning()
    await touch(elsewhere, 30, '5', { userId: zed.id, teamId: other!.id, activityTypeId: otherType!.id })

    currentUserId = lee.id
    const r = await get(`teamId=${team.id}&weeks=12`)
    expect(r.status).toBe(200)
    const d = r.json.data!
    expect(d.scope).toBe('aligned')
    expect(d.withSe).toEqual({ deals: 2, won: 1, lost: 1, wonAcv: 1000, lostAcv: 400, wonHours: 12.5, lostHours: 3 })
    expect(d.withoutSe).toEqual({ deals: 5, won: 2, lost: 3, wonAcv: 70, lostAcv: 190, wonHours: 0, lostHours: 0 })
    expect(d.buckets.map((b) => [b.key, b.group.deals])).toEqual([['none', 5], ['light', 1], ['medium', 1], ['heavy', 0], ['deep', 0]])
    expect(d.periods.reduce((n, p) => n + p.withSe.deals + p.withoutSe.deals, 0)).toBe(7)
    const body = JSON.stringify(r.json)
    for (const hidden of ['Ann Engineer', 'Rita Rep', 'Secret deal', wonWorked, lostAlone, wonAlone, rita.id]) expect(body).not.toContain(hidden)

    // The ACV Range chip narrows the deals; a person with no reps has none.
    expect((await get(`teamId=${team.id}&weeks=12&acv=400%2B`)).json.data!.withSe.deals).toBe(2)
    expect((await get(`teamId=${team.id}&weeks=12&acv=400%2B`)).json.data!.withoutSe.deals).toBe(0)
    const none = (await get(`teamId=${team.id}&weeks=12&userIds=${lee.id}`)).json.data!
    expect(none.withSe.deals + none.withoutSe.deals).toBe(0)
  })

  it('counts every closed deal while the team has no alignment, and says so', async () => {
    const { team, lee, rep, deal } = await seed()
    await deal(await rep('Loose Rep', null), true, '10')
    currentUserId = lee.id
    const d = (await get(`teamId=${team.id}&weeks=12`)).json.data!
    expect(d.scope).toBe('all')
    expect(d.withoutSe.deals).toBeGreaterThanOrEqual(1)
  })

  it('refuses a contributor', async () => {
    const { team, ann } = await seed()
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}&weeks=12`)).status).toBe(403)
  })
})
