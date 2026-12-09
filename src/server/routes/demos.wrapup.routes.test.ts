// Demos, phase 4 (v1.507.0), against pglite: the wrap-up of a demo into its
// activity. Who may add it, when, what it changes on the activity and that
// adding it again replaces the earlier text.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoDetail, DemoSummary } from '../../shared/demoRecord.js'
import type { DemoWrapupResult } from '../../shared/demoWrapup.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

const queued: string[] = []
vi.mock('../services/crm/index.js', async () => {
  const actual = await vi.importActual<typeof import('../services/crm/index.js')>('../services/crm/index.js')
  return { ...actual, queueCrmActivitySync: (id: string) => { queued.push(id) } }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { rep: '', peer: '', team: '', product: '', type: '', activity: '', demo: '', loose: '' }

async function call<T = unknown>(as: string, method: string, path: string, body?: unknown) {
  actingAs = as
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

async function user(name: string): Promise<string> {
  const [row] = await testDb.insert(schema.users).values({
    oktaId: `okta-${crypto.randomUUID()}`, email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, displayName: name,
  }).returning()
  return row!.id
}

async function logged(extra: Partial<typeof schema.activities.$inferInsert> = {}): Promise<string> {
  const [row] = await testDb.insert(schema.activities).values({
    userId: ids.rep, teamId: ids.team, activityTypeId: ids.type, title: 'Initech walkthrough', status: 'draft', notes: 'My own line',
    startDatetime: new Date('2027-02-03T15:00:00.000Z'), endDatetime: new Date('2027-02-03T15:45:00.000Z'), effortHours: '0.75', ...extra,
  }).returning()
  return row!.id
}

const activityRow = async (id: string) => (await testDb.select().from(schema.activities).where(eq(schema.activities.id, id)))[0]!
const wrap = (as: string, demoId: string, body: unknown) => call<DemoWrapupResult>(as, 'POST', `/${demoId}/wrapup`, body)

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Wrap Team', slug: `wrap-${crypto.randomUUID()}` }).returning()
  ids.team = team!.id
  ids.rep = await user('Wrap Rep')
  ids.peer = await user('Wrap Peer')
  await testDb.insert(schema.teamMembers).values([
    { teamId: ids.team, userId: ids.rep, role: 'contributor' },
    { teamId: ids.team, userId: ids.peer, role: 'contributor' },
  ])
  const [product] = await testDb.insert(schema.products).values({ name: 'Acme Vault', demoStatus: 'published' }).returning()
  ids.product = product!.id
  await testDb.insert(schema.productTeams).values({ productId: ids.product, teamId: ids.team })
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: ids.team, name: 'Demo', sortOrder: 1, isDemoType: true }).returning()
  ids.type = type!.id
  ids.activity = await logged()

  const { setDemosSettings } = await import('../services/demos/settings.js')
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await setDemosSettings({ enabled: true })

  const made = await call<DemoSummary>(ids.rep, 'POST', '', { teamId: ids.team, title: 'Initech', noDeal: true, productIds: [ids.product], activityId: ids.activity })
  expect(made.status).toBe(201)
  ids.demo = made.json.data.id
  const loose = await call<DemoSummary>(ids.rep, 'POST', '', { teamId: ids.team, title: 'No activity', noDeal: true, productIds: [ids.product], meetingMinutes: 30 })
  ids.loose = loose.json.data.id
})

describe('wrapping a demo up into its activity', () => {
  it('waits for the run to end or the review to have an outcome', async () => {
    const res = await wrap(ids.rep, ids.demo, { text: 'Too soon' })
    expect([res.status, res.json.error]).toEqual([409, 'errors.demos.wrapup_too_early'])
    expect((await activityRow(ids.activity)).notes).toBe('My own line')
  })

  it('is the owner\'s alone', async () => {
    expect((await call(ids.rep, 'PATCH', `/${ids.demo}/review`, { outcome: 'landed_well', outcomeSummary: 'Went well', nextStep: '', followUps: [] })).status).toBe(200)
    expect((await wrap(ids.peer, ids.demo, { text: 'Not mine' })).status).toBe(403)
    expect((await activityRow(ids.activity)).notes).toBe('My own line')
  })

  it('refuses an empty or oversized text and hours off the quarter hour', async () => {
    for (const body of [{ text: '   ' }, { text: 'x'.repeat(3001) }, { text: 'ok', effortHours: 0.4 }, { text: 'ok', effortHours: 25 }]) {
      const res = await wrap(ids.rep, ids.demo, body)
      expect([res.status, res.json.error]).toEqual([400, 'errors.demos.wrapup_invalid'])
    }
  })

  it('adds the text after the notes, leaves the hours alone unless asked, and marks the demo', async () => {
    const res = await wrap(ids.rep, ids.demo, { text: 'Demo wrap-up: Initech\nOutcome: Landed well' })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({ effortHours: 0.75, resynced: false })
    const a = await activityRow(ids.activity)
    expect(a.notes).toBe('My own line\n\nDemo wrap-up: Initech\nOutcome: Landed well')
    expect(Number(a.effortHours)).toBe(0.75)
    expect(queued).toEqual([])
    const detail = (await call<DemoDetail>(ids.rep, 'GET', `/${ids.demo}`)).json.data
    expect(detail.wrappedUpAt).toBe(res.json.data.wrappedUpAt)
  })

  it('replaces the earlier text when added again, and sets the hours when asked', async () => {
    const res = await wrap(ids.rep, ids.demo, { text: 'Demo wrap-up: Initech\nOutcome: Mixed', effortHours: 1.25 })
    expect(res.json.data).toMatchObject({ effortHours: 1.25, resynced: false })
    const a = await activityRow(ids.activity)
    expect(a.notes).toBe('My own line\n\nDemo wrap-up: Initech\nOutcome: Mixed')
    expect(Number(a.effortHours)).toBe(1.25)
  })

  it('sends a submitted activity linked to a CRM record back to the write-back queue', async () => {
    await testDb.update(schema.activities).set({ status: 'submitted', crmWhatId: 'OPP-1', crmWhatType: 'Opportunity', crmSyncStatus: 'synced' }).where(eq(schema.activities.id, ids.activity))
    const res = await wrap(ids.rep, ids.demo, { text: 'Demo wrap-up: Initech\nOutcome: Landed well' })
    expect(res.json.data.resynced).toBe(true)
    expect(queued).toEqual([ids.activity])
    expect((await activityRow(ids.activity)).crmSyncStatus).toBe('pending')
  })

  it('refuses notes that would not fit, and an activity past its 90 days', async () => {
    await testDb.update(schema.activities).set({ notes: 'n'.repeat(4990) }).where(eq(schema.activities.id, ids.activity))
    const long = await wrap(ids.rep, ids.demo, { text: 'A wrap-up that does not fit any more' })
    expect([long.status, long.json.error]).toEqual([400, 'errors.demos.wrapup_too_long'])
    await testDb.update(schema.activities).set({ notes: '', createdAt: new Date(Date.now() - 91 * 86_400_000) }).where(eq(schema.activities.id, ids.activity))
    const old = await wrap(ids.rep, ids.demo, { text: 'Late' })
    expect([old.status, old.json.error]).toEqual([403, 'errors.activities.read_only_after_90_days'])
  })

  it('has nowhere to write for a demo with no activity', async () => {
    await call(ids.rep, 'PATCH', `/${ids.loose}/review`, { outcome: 'mixed', outcomeSummary: '', nextStep: '', followUps: [] })
    const res = await wrap(ids.rep, ids.loose, { text: 'Nowhere' })
    expect([res.status, res.json.error]).toEqual([409, 'errors.demos.wrapup_no_activity'])
  })
})
