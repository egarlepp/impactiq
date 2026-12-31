// The Projects tab of a demo (v1.516.0) against pglite: Projects come from
// other activities on the demo's Opportunity and Account, never from the demo,
// and only from activities the caller may read.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { testUuid } from '../../shared/testIds.js'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoProjects } from '../../shared/demoProjects.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function get(as: string, demoId: string) {
  currentUserId = as
  const res = await fetch(`${base}/api/demos/${demoId}/projects`)
  return { status: res.status, json: await res.json() as { data: DemoProjects; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

async function seed() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const mkUser = async (name: string) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role: 'contributor' })
    return u!
  }
  const owner = await mkUser('Owner')
  const peer = await mkUser('Peer')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const opp = `opp-${crypto.randomUUID()}`
  const otherOpp = `opp-${crypto.randomUUID()}`
  const account = `acct-${crypto.randomUUID()}`
  const mk = async (userId: string, daysAgo: number, extra: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const start = new Date(Date.now() - daysAgo * 86_400_000)
    const [a] = await testDb.insert(schema.activities).values({
      userId, teamId: team!.id, title: 'A', activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: '1.5',
      crmWhatId: opp, crmWhatType: 'Opportunity', crmWhatName: 'Hooli Expansion', crmAccountId: account, crmAccountName: 'Hooli',
      ...extra,
    }).returning()
    return a!
  }
  const project = (id: string, name: string, status: string) => ({ crmRelatedType: 'CriteriaIQ', crmRelatedId: id, crmRelatedName: name, crmEvalStatus: status })
  const demoActivity = await mk(owner.id, 1)
  await mk(peer.id, 3, project(testUuid(11), 'Expansion POC', 'In Progress'))
  await mk(owner.id, 5, project(testUuid(11), 'Expansion POC', 'Planning'))
  await mk(peer.id, 90, { ...project(testUuid(7), 'First pilot', 'Won'), crmWhatId: otherOpp, crmWhatName: 'Hooli Initial' })
  await mk(peer.id, 2, { ...project(testUuid(99), 'Unshared draft', 'Planning'), status: 'draft' })
  const [demo] = await testDb.insert(schema.demos).values({ userId: owner.id, teamId: team!.id, activityId: demoActivity.id, title: 'Hooli demo' }).returning()
  const [standalone] = await testDb.insert(schema.demos).values({ userId: owner.id, teamId: team!.id, title: 'On its own' }).returning()
  return { owner, peer, demo: demo!, standalone: standalone! }
}

describe('GET /api/demos/:id/projects', () => {
  it('lists Projects on the Opportunity, then the earlier ones on the Account', async () => {
    const s = await seed()
    const { status, json } = await get(s.owner.id, s.demo.id)
    expect(status).toBe(200)
    expect(json.data.opportunity).toEqual({ name: 'Hooli Expansion' })
    expect(json.data.account).toEqual({ name: 'Hooli' })
    expect(json.data.onOpportunity).toHaveLength(1)
    expect(json.data.onOpportunity[0]).toMatchObject({ name: 'Expansion POC', status: 'In Progress', activities: 2, hours: 3, source: 'criteriaiq' })
    expect(json.data.onAccount.map((p) => [p.name, p.opportunityName])).toEqual([['First pilot', 'Hooli Initial']])
  })

  it("never shows a Project only another person's draft links", async () => {
    const s = await seed()
    const { json } = await get(s.owner.id, s.demo.id)
    expect([...json.data.onOpportunity, ...json.data.onAccount].map((p) => p.name)).not.toContain('Unshared draft')
    const asPeer = await get(s.peer.id, s.demo.id)
    expect(asPeer.json.data.onOpportunity.map((p) => p.name).sort()).toEqual(['Expansion POC', 'Unshared draft'])
  })

  it('stays empty for a demo that was not planned from an activity', async () => {
    const s = await seed()
    const { status, json } = await get(s.owner.id, s.standalone.id)
    expect(status).toBe(200)
    expect(json.data).toEqual({ opportunity: null, account: null, onOpportunity: [], onAccount: [] })
  })
})
