// 1:1 Prep page (routes/dashboards/oneToOne.ts, v1.628.0) against pglite: who
// may open whose page, and what it counts (submitted work on open deals, the
// team's last touch for a quiet deal, demos only while Demos is on, skills only
// with the score grants).
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { and, eq } from 'drizzle-orm'
import type { TestDb } from '../../db/testDb.js'
import type { OneToOnePageData, OneToOnePerson } from '../../../shared/oneToOne.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''
let setDemos: (on: boolean) => Promise<unknown>

async function get<T>(path: string) {
  const res = await fetch(`${base}/api/dashboards/one-to-one${path}`)
  return { status: res.status, json: await res.json() as { data: T | null; error: string | null } }
}
const page = (teamId: string, userId: string) => get<OneToOnePageData>(`?teamId=${teamId}&userId=${userId}`)
const people = async (teamId: string) => (await get<OneToOnePerson[]>(`/people?teamId=${teamId}`)).json.data!.map((p) => p.name)

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { oneToOneDashRoutes } = await import('./oneToOne.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', oneToOneDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const settings = await import('../../services/demos/settings.js')
  setDemos = (enabled) => settings.setDemosSettings({ enabled })
  await setDemos(true)
})

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY)

async function mkTeam() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', crmObjectType: 'Event', sortOrder: 1 }).returning()
  return { id: team!.id, typeId: type!.id }
}
type Team = Awaited<ReturnType<typeof mkTeam>>
async function mkUser(name: string, extra: Partial<typeof schema.users.$inferInsert> = {}) {
  const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name, ...extra }).returning()
  return u!
}
const join = (teamId: string, userId: string, role: 'contributor' | 'leader' | 'team_admin') => testDb.insert(schema.teamMembers).values({ teamId, userId, role })

async function log(team: Team, userId: string, days: number, hours: string, deal: string | null, extra: Partial<typeof schema.activities.$inferInsert> = {}) {
  await testDb.insert(schema.activities).values({
    userId, teamId: team.id, activityTypeId: team.typeId, title: 'Work', status: 'submitted',
    startDatetime: ago(days), endDatetime: new Date(ago(days).getTime() + 3_600_000), effortHours: hours,
    ...(deal ? { crmWhatId: `opp-${deal}`, crmWhatType: 'Opportunity' as const, crmWhatName: deal } : {}), ...extra,
  })
}

/** A team with Ann on it and Lee leading it. */
async function setup() {
  const team = await mkTeam()
  const ann = await mkUser('Ann'); await join(team.id, ann.id, 'contributor')
  const lee = await mkUser('Lee'); await join(team.id, lee.id, 'leader')
  currentUserId = lee.id
  return { team, ann, lee }
}

describe('who may open a 1:1 Prep page', () => {
  it("opens for the person's own leaders and App Admins, and never for the person", async () => {
    const { team, ann, lee } = await setup()
    const boss = await mkUser('Boss', { isAppAdmin: true })
    const gone = await mkUser('Gone', { disabledAt: new Date() }); await join(team.id, gone.id, 'contributor')

    expect((await page(team.id, ann.id)).status).toBe(200)
    expect(await people(team.id)).toEqual(['Ann'])
    expect((await page(team.id, lee.id)).status).toBe(403)
    expect((await page(team.id, gone.id)).status).toBe(403)
    expect((await get(`?teamId=${team.id}&userId=nope`)).status).toBe(400)

    currentUserId = boss.id
    expect((await page(team.id, ann.id)).status).toBe(200)
    currentUserId = ann.id
    expect((await page(team.id, ann.id)).status).toBe(403)
    expect((await page(team.id, lee.id)).status).toBe(403)
    expect(await people(team.id)).toEqual([])
  })

  it('refuses a leader of another team, also one who can see all teams', async () => {
    const { team, ann } = await setup()
    const elsewhere = await mkTeam()
    for (const canSeeAllTeams of [false, true]) {
      const other = await mkUser('Other', { canSeeAllTeams }); await join(elsewhere.id, other.id, 'leader')
      currentUserId = other.id
      expect((await page(team.id, ann.id)).status).toBe(403)
      expect((await page(elsewhere.id, ann.id)).status).toBe(403)
      expect(await people(team.id)).toEqual([])
    }
  })

  it('follows the Role Management grant', async () => {
    const { team, ann } = await setup()
    const row = and(eq(schema.rolePermissions.role, 'leader'), eq(schema.rolePermissions.pageKey, 'dashboard.oneToOne'))
    await testDb.update(schema.rolePermissions).set({ hasAccess: false }).where(row)
    expect((await page(team.id, ann.id)).status).toBe(403)
    await testDb.update(schema.rolePermissions).set({ hasAccess: true }).where(row)
    expect((await page(team.id, ann.id)).status).toBe(200)
  })
})

describe('what the page counts', () => {
  it('counts submitted work, on open deals, and goes by the team for a quiet one', async () => {
    const { team, ann, lee } = await setup()
    await log(team, ann.id, 45, '6', 'Quiet')
    await log(team, ann.id, 40, '3', 'Shared')
    await log(team, lee.id, 5, '2', 'Shared')
    await log(team, ann.id, 50, '4', 'Lost', { crmIsClosed: true, crmIsWon: false })
    await log(team, ann.id, 41, '8', 'Drafted', { status: 'draft' })
    await log(team, ann.id, 42, '1.5', null)

    const d = (await page(team.id, ann.id)).json.data!
    expect(d.deals.map((x) => [x.name, x.hours, x.quietDays])).toEqual([['Quiet', 6, 45], ['Shared', 3, null]])
    expect(d.weeks).toHaveLength(26)
    expect(d.weeks.reduce((n, w) => n + w.hours, 0)).toBeCloseTo(14.5)
    expect(JSON.stringify(d)).not.toContain('Drafted')
    expect(JSON.stringify(d)).not.toContain('opp-')
  })

  it("lists the person's own demos, and none while Demos is off", async () => {
    const { team, ann, lee } = await setup()
    const demo = (userId: string, title: string, days: number, extra: Partial<typeof schema.demos.$inferInsert>) =>
      testDb.insert(schema.demos).values({ userId, teamId: team.id, title, scheduledStart: ago(days), ...extra })
    const held = { status: 'completed' as const, disposition: 'completed' as const, runStartedAt: ago(9), runEndedAt: ago(9) }
    await demo(ann.id, 'Held', 9, { ...held, followUps: [{ id: '1', text: 'Send notes', done: false, due: null }, { id: '2', text: 'Call', done: true, due: null }] })
    await demo(ann.id, 'Coming', -3, {})
    await demo(lee.id, 'Not hers', 9, { ...held, followUps: [{ id: '3', text: 'Other', done: false, due: null }] })

    const d = (await page(team.id, ann.id)).json.data!.demos!
    expect(d.items.map((i) => [i.kind, i.text])).toEqual([['follow_up', 'Send notes']])
    expect(d.followUps).toEqual({ total: 2, done: 1 })
    expect(d.next?.title).toBe('Coming')

    await setDemos(false)
    expect((await page(team.id, ann.id)).json.data!.demos).toBeNull()
    await setDemos(true)
  })

  it('sends skills only with the 1:1 grant on assessment scores', async () => {
    const { team, ann } = await setup()
    expect((await page(team.id, ann.id)).json.data!.skills).toEqual({ prep: null })
    await testDb.update(schema.rolePermissions).set({ hasAccess: false })
      .where(and(eq(schema.rolePermissions.role, 'leader'), eq(schema.rolePermissions.pageKey, 'assessments.one_to_one')))
    expect((await page(team.id, ann.id)).json.data!.skills).toBeNull()
  })
})
