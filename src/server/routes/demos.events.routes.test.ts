// Demo event webhooks (v1.529.0) against pglite: planning, starting and
// reviewing a demo each queue one event for a subscribed webhook, and the
// payload leaves out notes, the review's text and a private meeting's title.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoSummary } from '../../shared/demoRecord.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { rep: '', team: '', product: '', type: '' }

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/demos${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

interface Payload { type: string; data: { demo: Record<string, unknown>; user: { id: string }; team: { id: string }; crm: Record<string, unknown> | null } }
async function queued(): Promise<Payload[]> {
  const rows = await testDb.select().from(schema.eventWebhookDeliveries)
  return rows.map((r) => r.payload as Payload)
}

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const { encryptToken } = await import('../services/config/crypto.js')
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  ids.team = team!.id
  const [rep] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'event.rep@example.com', displayName: 'Event Rep' }).returning()
  ids.rep = rep!.id
  actingAs = ids.rep
  await testDb.insert(schema.teamMembers).values({ teamId: ids.team, userId: ids.rep, role: 'contributor' })
  const [product] = await testDb.insert(schema.products).values({ name: 'Acme Vault', demoStatus: 'published' }).returning()
  ids.product = product!.id
  await testDb.insert(schema.productTeams).values({ productId: ids.product, teamId: ids.team })
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: ids.team, name: 'Demo', sortOrder: 1 }).returning()
  ids.type = type!.id
  await testDb.insert(schema.eventWebhooks).values({
    name: 'n8n', url: 'https://203.0.113.10/hook', secretEncrypted: encryptToken('whsec_test'),
    events: ['demo.planned', 'demo.started', 'demo.reviewed'],
  })

  const { setDemosSettings } = await import('../services/demos/settings.js')
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await setDemosSettings({ enabled: true })
})

beforeEach(async () => { await testDb.delete(schema.eventWebhookDeliveries) })

async function activity(values: { isPrivateMeeting?: boolean; status?: 'draft' | 'submitted' } = {}) {
  const start = new Date('2026-12-01T15:00:00Z')
  const [row] = await testDb.insert(schema.activities).values({
    userId: ids.rep, teamId: ids.team, title: 'Secret board meeting', activityTypeId: ids.type, status: values.status ?? 'submitted',
    startDatetime: start, endDatetime: new Date(start.getTime() + 3600_000), effortHours: '1.00',
    isPrivateMeeting: values.isPrivateMeeting ?? false,
    crmWhatType: 'Opportunity', crmWhatId: '006X', crmWhatName: 'Initech renewal', crmAccountId: '001X', crmAccountName: 'Initech',
  }).returning()
  return row!.id
}

describe('demo event webhooks', () => {
  it('queues demo.planned, demo.started and demo.reviewed, once each', async () => {
    const made = await call<DemoSummary>('POST', '', {
      teamId: ids.team, title: 'Initech', noDeal: true, productIds: [ids.product], meetingMinutes: 30, notes: 'Bring the CFO deck',
      activityId: await activity(),
    })
    expect(made.status).toBe(201)
    const id = made.json.data.id
    let events = await queued()
    expect(events.map((e) => e.type)).toEqual(['demo.planned'])
    expect(events[0]!.data.demo).toMatchObject({ id, title: 'Initech', isPrivateMeeting: false, status: 'planned', meetingMinutes: 30, products: [{ id: ids.product, name: 'Acme Vault' }] })
    expect(events[0]!.data.user.id).toBe(ids.rep)
    expect(events[0]!.data.team.id).toBe(ids.team)
    expect(events[0]!.data.crm).toMatchObject({ whatId: '006X', accountName: 'Initech' })

    expect((await call('POST', `/${id}/run/start`)).status).toBe(200)
    // A second click on Start changes nothing and raises nothing.
    expect((await call('POST', `/${id}/run/start`)).status).toBe(200)
    expect((await call('POST', `/${id}/run/end`)).status).toBe(200)
    // Review text alone raises nothing; the disposition does, and a next step after it does not.
    expect((await call('PATCH', `/${id}/review`, { outcomeSummary: 'They asked about pricing' })).status).toBe(200)
    expect((await call('PATCH', `/${id}/review`, { disposition: 'no_show' })).status).toBe(200)
    expect((await call('PATCH', `/${id}/review`, { disposition: 'no_show', nextStep: { writeIn: 'Call Friday' } })).status).toBe(200)
    events = await queued()
    expect(events.map((e) => e.type).sort()).toEqual(['demo.planned', 'demo.reviewed', 'demo.started'])
    const reviewed = events.find((e) => e.type === 'demo.reviewed')!
    expect(reviewed.data.demo).toMatchObject({ status: 'completed', disposition: 'no_show', assessment: null, sentiment: null })
    // Nothing the presenter wrote travels.
    const text = JSON.stringify(events)
    for (const secret of ['CFO deck', 'pricing', 'Send the quote', 'Call Friday']) expect(text).not.toContain(secret)
  })

  it("leaves out the title on a private meeting, and the CRM names of a draft activity", async () => {
    const made = await call<DemoSummary>('POST', '', {
      teamId: ids.team, title: 'Secret board demo', noDeal: true, productIds: [ids.product], activityId: await activity({ isPrivateMeeting: true, status: 'draft' }),
    })
    expect(made.status).toBe(201)
    const [event] = await queued()
    expect(event!.data.demo).toMatchObject({ title: null, isPrivateMeeting: true })
    expect(event!.data.crm).toBeNull()
    expect(JSON.stringify(event)).not.toContain('Secret')
  })

  it('queues nothing for a webhook that does not subscribe', async () => {
    await testDb.update(schema.eventWebhooks).set({ events: ['activity.submitted'] }).where(eq(schema.eventWebhooks.name, 'n8n'))
    const made = await call<DemoSummary>('POST', '', { teamId: ids.team, title: 'Globex', noDeal: true, productIds: [ids.product] })
    expect(made.status).toBe(201)
    expect(await queued()).toHaveLength(0)
  })
})
