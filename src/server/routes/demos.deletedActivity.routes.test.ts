// A demo whose activity is deleted (v1.542.0) against pglite: it keeps the activity's record, remembers the
// activity, and the owner can link one of their other activities.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoActivityCandidate, DemoSummary } from '../../shared/demoRecord.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function call<T>(as: string, method: string, path: string, body?: unknown) {
  currentUserId = as
  const res = await fetch(`${base}/api/demos${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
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
  const mk = async (title: string, daysAgo: number, extra: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const start = new Date(Date.now() - daysAgo * 86_400_000)
    const [a] = await testDb.insert(schema.activities).values({
      userId: owner.id, teamId: team!.id, title, activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 45 * 60_000), effortHours: '0.75',
      ...extra,
    }).returning()
    return a!
  }
  const onOpp = { crmWhatId: opp, crmWhatType: 'Opportunity' as const, crmWhatName: 'Hooli Expansion', crmAccountName: 'Hooli', salesStage: 'Proposal', oppAmount: '50000.00' }
  const original = await mk('Hooli demo call', 2, onOpp)
  const sameOpp = await mk('Hooli follow-up', 30, onOpp)
  const noRecord = await mk('Internal prep', 1)
  const [demo] = await testDb.insert(schema.demos).values({ userId: owner.id, teamId: team!.id, activityId: original.id, title: 'Hooli', noDeal: true }).returning()
  return { owner, peer, original, sameOpp, noRecord, demo: demo! }
}

describe('a demo whose activity is deleted', () => {
  it('keeps the record, remembers the activity and is unlinked', async () => {
    const s = await seed()
    const { detachDemosFromActivities } = await import('../services/demos/detachActivity.js')
    expect(await detachDemosFromActivities([s.original.id])).toBe(1)
    const { json } = await call<DemoSummary>(s.owner.id, 'GET', `/${s.demo.id}`)
    expect(json.data.activityId).toBeNull()
    expect(json.data.crm).toMatchObject({ whatType: 'Opportunity', whatName: 'Hooli Expansion', accountName: 'Hooli', salesStage: 'Proposal', amount: 50000, source: 'demo' })
    expect(json.data.deletedActivity).toMatchObject({ title: 'Hooli demo call', start: s.original.startDatetime.toISOString() })
    const asPeer = await call<DemoSummary>(s.peer.id, 'GET', `/${s.demo.id}`)
    expect(asPeer.json.data.deletedActivity?.title).toBeNull()
  })

  it('offers the owner activities on the same record first, and only the owner', async () => {
    const s = await seed()
    const { detachDemosFromActivities } = await import('../services/demos/detachActivity.js')
    await detachDemosFromActivities([s.original.id])
    await testDb.update(schema.activities).set({ isArchived: true }).where((await import('drizzle-orm')).eq(schema.activities.id, s.original.id))
    const { json } = await call<DemoActivityCandidate[]>(s.owner.id, 'GET', `/${s.demo.id}/activity-candidates`)
    expect(json.data.map((c) => c.id)).toEqual([s.sameOpp.id, s.noRecord.id])
    expect(json.data[0]!.sameRecord).toBe(true)
    expect((await call(s.peer.id, 'GET', `/${s.demo.id}/activity-candidates`)).status).toBe(403)
  })

  it('links another activity; one with no record keeps the demo\'s record', async () => {
    const s = await seed()
    const { detachDemosFromActivities } = await import('../services/demos/detachActivity.js')
    await detachDemosFromActivities([s.original.id])
    const linked = await call<DemoSummary>(s.owner.id, 'PUT', `/${s.demo.id}/activity`, { activityId: s.noRecord.id })
    expect(linked.status).toBe(200)
    expect(linked.json.data.activityId).toBe(s.noRecord.id)
    expect(linked.json.data.deletedActivity).toBeNull()
    expect(linked.json.data.crm).toMatchObject({ whatName: 'Hooli Expansion', source: 'demo' })
    expect(linked.json.data.meetingMinutes).toBe(45)
    expect((await call(s.owner.id, 'PUT', `/${s.demo.id}/activity`, { activityId: s.sameOpp.id })).status).toBe(409)
  })

  it('takes the new activity\'s own record when it has one, and refuses another person', async () => {
    const s = await seed()
    const { detachDemosFromActivities } = await import('../services/demos/detachActivity.js')
    await detachDemosFromActivities([s.original.id])
    expect((await call(s.peer.id, 'PUT', `/${s.demo.id}/activity`, { activityId: s.sameOpp.id })).status).toBe(403)
    const linked = await call<DemoSummary>(s.owner.id, 'PUT', `/${s.demo.id}/activity`, { activityId: s.sameOpp.id })
    expect(linked.json.data.crm).toMatchObject({ whatName: 'Hooli Expansion', source: 'activity' })
    const [row] = await testDb.select().from(schema.demos).where((await import('drizzle-orm')).eq(schema.demos.id, s.demo.id))
    expect(row!.crmWhatId).toBeNull()
  })
})
