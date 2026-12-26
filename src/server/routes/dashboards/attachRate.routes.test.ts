// Attach Rate breakdown (routes/dashboards/attachRate.ts, v1.630.1) against
// pglite: Coverage by Rep lists the deals' real owners, counts the deals with
// no SE, and its rows add up to the headline of /attach-rate.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { format } from 'date-fns'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

interface RepRow { name: string | null; coveredBy: string[]; owned: number; primary: number; secondary: number; none: number; primaryPct: number; secondaryPct: number; nonePct: number }

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function get<T>(path: string) {
  const res = await fetch(`${base}/api/dashboards/${path}`)
  return { status: res.status, data: (await res.json() as { data: T }).data }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { attachRateDashRoutes } = await import('./attachRate.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', attachRateDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

const DAY = 86_400_000
const FIELD = 'Assigned_SE__c'

describe('Attach Rate: Coverage by Rep', () => {
  it('lists the deal owners with every deal they own, and adds up to the headline', async () => {
    const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
    const mkUser = async (name: string, role: 'contributor' | 'leader') => {
      const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
      await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
      return u!
    }
    const ann = await mkUser('Ann Engineer', 'contributor')
    const bo = await mkUser('Bo Engineer', 'contributor')
    const lee = await mkUser('Lee', 'leader')
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
    await testDb.insert(schema.attachRateFields).values({ teamId: team!.id, crmObject: 'Opportunity', fieldApi: FIELD })
    // Reps show up whether or not anyone is aligned to them: Raj has nobody.
    for (const [id, name] of [['005RITA', 'Rita Rep'], ['005RAJ', 'Raj Rep']] as const) await testDb.insert(schema.crmUsers).values({ id, name })
    for (const u of [bo, ann]) await testDb.insert(schema.crmUserAlignments).values({ userId: u.id, crmUserId: '005RITA', role: 'owner' })

    const deal = async (ownerId: string | null, ownerName: string | null, se: string[] = []) => {
      const id = `006${crypto.randomUUID().slice(0, 12)}`
      await testDb.insert(schema.crmOpportunityCoverage).values({
        oppId: id, oppName: 'Deal', ownerId, ownerName, stageName: 'Proposal', totalAcv: '1000',
        createdDate: format(new Date(Date.now() - 5 * DAY), 'yyyy-MM-dd'), fieldValues: { [`Opportunity::${FIELD}`]: se },
      })
      return id
    }
    const touch = async (opp: string, status: 'draft' | 'submitted') => {
      const start = new Date(Date.now() - 2 * DAY)
      await testDb.insert(schema.activities).values({
        userId: ann.id, teamId: team!.id, title: 'Call', activityTypeId: type!.id, status,
        startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: '1',
        crmWhatType: 'Opportunity', crmWhatId: opp, crmWhatName: 'Deal',
      })
    }
    // Rita: one with an Assigned SE who isn't one of the people covering her, one by activity, two with no SE.
    await deal('005RITA', 'Rita Rep', ['Someone Else'])
    await touch(await deal('005RITA', 'Rita Rep'), 'submitted')
    await touch(await deal('005RITA', 'Rita Rep'), 'draft')
    await deal('005RITA', 'Rita Rep')
    await deal('005RAJ', 'Raj Rep')
    await deal(null, null, ['Ann Engineer'])

    currentUserId = lee.id
    const { status, data } = await get<{ repOwned: RepRow[] }>(`attach-rate-breakdown?teamId=${team!.id}&weeks=8`)
    expect(status).toBe(200)
    expect(data.repOwned.map((r) => r.name)).toEqual(['Rita Rep', null, 'Raj Rep'])
    expect(data.repOwned[0]).toMatchObject({
      coveredBy: ['Ann Engineer', 'Bo Engineer'], owned: 4, primary: 1, secondary: 1, none: 2, primaryPct: 25, secondaryPct: 25, nonePct: 50,
    })
    expect(data.repOwned[1]).toMatchObject({ coveredBy: [], owned: 1, primary: 1, none: 0 })
    expect(data.repOwned[2]).toMatchObject({ coveredBy: [], owned: 1, primary: 0, secondary: 0, none: 1, nonePct: 100 })

    const head = (await get<{ total: number; attached: number }>(`attach-rate?teamId=${team!.id}&weeks=8`)).data
    const sum = (k: 'owned' | 'none') => data.repOwned.reduce((n, r) => n + r[k], 0)
    expect(sum('owned')).toBe(head.total)
    expect(sum('owned') - sum('none')).toBe(head.attached)

    // Picking a person keeps only the reps that person covers.
    const mine = await get<{ repOwned: RepRow[] }>(`attach-rate-breakdown?teamId=${team!.id}&weeks=8&userIds=${bo.id}`)
    expect(mine.data.repOwned.map((r) => [r.name, r.owned])).toEqual([['Rita Rep', 4]])
  })
})
