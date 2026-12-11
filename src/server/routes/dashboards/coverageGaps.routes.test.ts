// Pipeline Coverage Gaps dashboard (routes/dashboards/coverageGaps.ts, v1.601.0)
// against pglite: open deals of the reps the team covers, split into no
// activity / gone quiet / covered; drafts and other teams' activity do not
// cover a deal; closed, Cancelled and unaligned deals are left out; with no
// alignment every open deal is listed; no record id or ImpactIQ user is sent;
// a contributor is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { format } from 'date-fns'
import type { TestDb } from '../../db/testDb.js'
import type { CoverageGaps } from '../../../shared/coverageGaps.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

// Admin → Sales Stages with one stage set: an open deal parked in it is not pipeline.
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
  const res = await fetch(`${base}/api/dashboards/coverage-gaps?${query}`)
  return { status: res.status, json: await res.json() as { data: CoverageGaps | null; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { coverageGapsDashRoutes } = await import('./coverageGaps.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', coverageGapsDashRoutes)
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
  const bo = await mkUser('Bo Engineer', 'contributor')
  const lee = await mkUser('Lee', 'leader')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const rep = async (name: string, coveredBy: { id: string } | null) => {
    const id = `005${crypto.randomUUID().slice(0, 12)}`
    await testDb.insert(schema.crmUsers).values({ id, name })
    if (coveredBy) await testDb.insert(schema.crmUserAlignments).values({ userId: coveredBy.id, crmUserId: id, role: 'owner' })
    return { id, name }
  }
  const deal = async (name: string, owner: { id: string; name: string }, extra: Partial<typeof schema.crmOpportunityCoverage.$inferInsert> = {}) => {
    const id = oppId()
    await testDb.insert(schema.crmOpportunityCoverage).values({
      oppId: id, oppName: name, ownerId: owner.id, ownerName: owner.name, stageName: 'Proposal',
      createdDate: day(-60), closeDate: day(90), totalAcv: '1000', ...extra,
    })
    return id
  }
  const touch = async (opp: string, daysAgo: number, extra: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const start = new Date(Date.now() - daysAgo * DAY)
    await testDb.insert(schema.activities).values({
      userId: ann.id, teamId: team!.id, title: 'Call', activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: '1',
      crmWhatType: 'Opportunity', crmWhatId: opp, crmWhatName: 'Deal', ...extra,
    })
  }
  return { team: team!, ann, bo, lee, type: type!, mkUser, rep, deal, touch }
}

describe('Pipeline Coverage Gaps dashboard', () => {
  it('lists the gaps among the open deals of the reps the team covers', async () => {
    const { team, ann, bo, lee, mkUser, rep, deal, touch } = await seed()
    const tag = crypto.randomUUID().slice(0, 6)
    const rita = await rep(`Rita Rep ${tag}`, ann)
    const raj = await rep(`Raj Rep ${tag}`, bo)
    const stranger = await rep(`Other Rep ${tag}`, null)

    const never = await deal(`Never ${tag}`, rita, { totalAcv: '5000', closeDate: day(10) })
    const quiet = await deal(`Quiet ${tag}`, rita, { totalAcv: null, amount: '3000' })
    const fresh = await deal(`Fresh ${tag}`, raj, { totalAcv: '2000' })
    const draftOnly = await deal(`Draft only ${tag}`, raj, { totalAcv: '700', stageName: 'Discovery' })
    const elsewhere = await deal(`Elsewhere ${tag}`, raj, { totalAcv: '400', stageName: 'Discovery' })
    await deal(`Closed ${tag}`, rita, { isClosed: true, isWon: true })
    await deal(`Parked ${tag}`, rita, { stageName: 'Cancelled' })
    await deal(`Unaligned ${tag}`, stranger)

    await touch(quiet, 50)
    await touch(quiet, 40)
    await touch(fresh, 55)
    await touch(fresh, 3)
    await touch(draftOnly, 2, { status: 'draft' })
    // Another team's activity on the deal does not cover it for this team.
    const [other] = await testDb.insert(schema.teams).values({ name: 'O', slug: `o-${crypto.randomUUID()}` }).returning()
    const zed = await mkUser('Zed', 'contributor', other!.id)
    const [otherType] = await testDb.insert(schema.teamActivityTypes).values({ teamId: other!.id, name: 'Demo', sortOrder: 1 }).returning()
    await touch(elsewhere, 1, { userId: zed.id, teamId: other!.id, activityTypeId: otherType!.id })

    currentUserId = lee.id
    const r = await get(`teamId=${team.id}`)
    expect(r.status).toBe(200)
    const d = r.json.data!
    expect(d.scope).toBe('aligned')
    expect(d.asOf).not.toBeNull()
    expect(d.open).toEqual({ deals: 5, acv: 11100 })
    expect(d.uncovered).toEqual({ deals: 3, acv: 6100 })
    expect(d.quiet).toEqual({ deals: 1, acv: 3000 })
    expect(d.closingSoon).toEqual({ deals: 1, acv: 5000 })
    expect(d.rows.map((x) => [x.name, x.status])).toEqual([
      [`Never ${tag}`, 'uncovered'], [`Quiet ${tag}`, 'quiet'], [`Draft only ${tag}`, 'uncovered'], [`Elsewhere ${tag}`, 'uncovered'],
    ])
    expect(d.rows[0]).toMatchObject({ owner: rita.name, stage: 'Proposal', daysToClose: 10, daysSinceTouch: null, ageDays: 60 })
    expect(d.rows[1]!.daysSinceTouch).toBe(40)
    // Quiet waited 10 days and Fresh 5 for a first activity; three deals have none.
    expect(d.firstTouch).toEqual({ medianDays: 8, week: 1, month: 1, quarter: 0, later: 0, never: 3 })
    expect(d.stages).toEqual([
      { stage: 'Proposal', deals: 3, acv: 10000, uncovered: 1, uncoveredAcv: 5000, quiet: 1 },
      { stage: 'Discovery', deals: 2, acv: 1100, uncovered: 2, uncoveredAcv: 1100, quiet: 0 },
    ])
    const body = JSON.stringify(r.json)
    for (const hidden of ['Ann Engineer', 'Bo Engineer', never, quiet, fresh, rita.id, `Closed ${tag}`, `Parked ${tag}`, `Unaligned ${tag}`]) expect(body).not.toContain(hidden)

    // The Sales Stage and ACV Range chips narrow the deals.
    expect((await get(`teamId=${team.id}&stages=Discovery`)).json.data!.open).toEqual({ deals: 2, acv: 1100 })
    expect((await get(`teamId=${team.id}&acv=3000%2B`)).json.data!.open).toEqual({ deals: 2, acv: 8000 })

    // Picking a person narrows the deals to the reps that person covers.
    const mine = (await get(`teamId=${team.id}&userIds=${bo.id}`)).json.data!
    expect(mine.open.deals).toBe(3)
    expect(mine.rows.map((x) => x.name).sort()).toEqual([`Draft only ${tag}`, `Elsewhere ${tag}`])
  })

  it('lists every open deal while the team has no alignment, and says so', async () => {
    const { team, lee, bo, rep, deal } = await seed()
    const tag = crypto.randomUUID().slice(0, 6)
    const nobody = await rep(`Loose Rep ${tag}`, null)
    await deal(`Loose ${tag}`, nobody)
    currentUserId = lee.id
    const d = (await get(`teamId=${team.id}`)).json.data!
    expect(d.scope).toBe('all')
    expect(d.rows.map((x) => x.name)).toContain(`Loose ${tag}`)
    // A picked person with no reps has no deals, rather than everyone's.
    const picked = (await get(`teamId=${team.id}&userIds=${bo.id}`)).json.data!
    expect(picked.scope).toBe('aligned')
    expect(picked.open.deals).toBe(0)
  })

  it('refuses a contributor', async () => {
    const { team, ann } = await seed()
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}`)).status).toBe(403)
  })
})
