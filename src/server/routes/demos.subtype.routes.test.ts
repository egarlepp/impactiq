// The Subtype of a demo (v1.501.0), against pglite: which Subtypes Plan a Demo
// offers, what a demo keeps, and the name a Demo Template carries.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoActivityLink, DemoPlanningOptions, DemoSummary } from '../../shared/demoRecord.js'
import type { DemoTemplate } from '../../shared/demoTemplate.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { rep: '', peer: '', team: '', otherTeam: '', product: '', demoType: '', technical: '', executive: '', discovery: '', foreign: '' }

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

async function activityType(teamId: string, name: string, isDemoType: boolean, subtypes: string[]): Promise<{ id: string; subtypes: string[] }> {
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId, name, sortOrder: 1, isDemoType }).returning()
  await testDb.insert(schema.activityTypeTeams).values({ activityTypeId: type!.id, teamId })
  const rows = await testDb.insert(schema.teamActivityTypeSubtypes)
    .values(subtypes.map((n, i) => ({ teamActivityTypeId: type!.id, name: n, sortOrder: i }))).returning()
  return { id: type!.id, subtypes: rows.map((r) => r.id) }
}

const plan = (extra: Record<string, unknown> = {}) => ({ teamId: ids.team, title: 'Globex', noDeal: true, productIds: [ids.product], ...extra })

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}`, subtypesEnabled: true }).returning()
  const [otherTeam] = await testDb.insert(schema.teams).values({ name: 'Other Team', slug: `other-${crypto.randomUUID()}`, subtypesEnabled: true }).returning()
  ids.team = team!.id
  ids.otherTeam = otherTeam!.id
  ids.rep = await user('Rep One')
  ids.peer = await user('Rep Two')
  await testDb.insert(schema.teamMembers).values([
    { teamId: ids.team, userId: ids.rep, role: 'contributor' },
    { teamId: ids.team, userId: ids.peer, role: 'contributor' },
  ])
  const [product] = await testDb.insert(schema.products).values({ name: 'Acme Vault', demoStatus: 'published' }).returning()
  ids.product = product!.id
  await testDb.insert(schema.productTeams).values({ productId: ids.product, teamId: ids.team })

  const demo = await activityType(ids.team, 'Demo', true, ['Technical Demo', 'Executive Demo'])
  ids.demoType = demo.id
  ;[ids.technical, ids.executive] = demo.subtypes as [string, string]
  // A Subtype of a type that is not a demo type, and one of another team's demo type: neither is offered.
  ids.discovery = (await activityType(ids.team, 'Discovery', false, ['Technical Discovery'])).subtypes[0]!
  ids.foreign = (await activityType(ids.otherTeam, 'Demo', true, ['Partner Demo'])).subtypes[0]!

  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
})

describe('the Subtypes Plan a Demo offers', () => {
  it('lists the Subtypes of the team\'s demo types only, in their order', async () => {
    const res = await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)
    expect(res.json.data.subtypes).toEqual([
      { id: ids.technical, name: 'Technical Demo', typeId: ids.demoType, typeName: 'Demo' },
      { id: ids.executive, name: 'Executive Demo', typeId: ids.demoType, typeName: 'Demo' },
    ])
  })

  it('offers none while the team has Subtypes turned off, and refuses one sent anyway', async () => {
    await testDb.update(schema.teams).set({ subtypesEnabled: false }).where(eq(schema.teams.id, ids.team))
    expect((await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)).json.data.subtypes).toEqual([])
    const res = await call(ids.rep, 'POST', '/', plan({ subtypeId: ids.technical }))
    expect([res.status, res.json.error]).toEqual([400, 'errors.demos.subtype_not_available'])
    await testDb.update(schema.teams).set({ subtypesEnabled: true }).where(eq(schema.teams.id, ids.team))
  })
})

describe('a demo\'s Subtype', () => {
  let demoId = ''

  it('is kept with its name, and sent to a teammate too', async () => {
    const made = await call<DemoSummary>(ids.rep, 'POST', '/', plan({ subtypeId: ids.technical }))
    expect(made.status).toBe(201)
    expect([made.json.data.subtypeId, made.json.data.subtypeName]).toEqual([ids.technical, 'Technical Demo'])
    demoId = made.json.data.id
    const team = await call<DemoSummary[]>(ids.peer, 'GET', `/?scope=team&teamId=${ids.team}`)
    expect(team.json.data.find((d) => d.id === demoId)?.subtypeName).toBe('Technical Demo')
    // A demo with none is still planned: the form asks for it, the route does not.
    const none = await call<DemoSummary>(ids.rep, 'POST', '/', plan())
    expect([none.status, none.json.data.subtypeId, none.json.data.subtypeName]).toEqual([201, null, null])
  })

  it('refuses a Subtype of another type, another team\'s, and an unknown one', async () => {
    for (const subtypeId of [ids.discovery, ids.foreign, crypto.randomUUID()]) {
      const made = await call(ids.rep, 'POST', '/', plan({ subtypeId }))
      expect([made.status, made.json.error]).toEqual([400, 'errors.demos.subtype_not_available'])
      const changed = await call(ids.rep, 'PATCH', `/${demoId}`, { subtypeId })
      expect([changed.status, changed.json.error]).toEqual([400, 'errors.demos.subtype_not_available'])
    }
    expect((await call(ids.rep, 'POST', '/', plan({ subtypeId: 'not-an-id' }))).status).toBe(400)
  })

  it('changes and clears only when sent', async () => {
    const renamed = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { title: 'Globex, security team' })
    expect(renamed.json.data.subtypeName).toBe('Technical Demo')
    const changed = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { subtypeId: ids.executive })
    expect([changed.json.data.subtypeId, changed.json.data.subtypeName]).toEqual([ids.executive, 'Executive Demo'])
    const cleared = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { subtypeId: null })
    expect([cleared.json.data.subtypeId, cleared.json.data.subtypeName]).toEqual([null, null])
    expect((await call(ids.peer, 'PATCH', `/${demoId}`, { subtypeId: ids.technical })).status).toBe(403)
  })

  it('keeps the name it had after the Subtype is renamed or deleted', async () => {
    const [extra] = await testDb.insert(schema.teamActivityTypeSubtypes).values({ teamActivityTypeId: ids.demoType, name: 'Workshop', sortOrder: 9 }).returning()
    const made = await call<DemoSummary>(ids.rep, 'POST', '/', plan({ subtypeId: extra!.id }))
    await testDb.update(schema.teamActivityTypeSubtypes).set({ name: 'Hands-on Workshop' }).where(eq(schema.teamActivityTypeSubtypes.id, extra!.id))
    // Sending the same id again keeps the name the demo already has.
    const same = await call<DemoSummary>(ids.rep, 'PATCH', `/${made.json.data.id}`, { subtypeId: extra!.id, notes: 'Bring the lab.' })
    expect(same.json.data.subtypeName).toBe('Workshop')
    await testDb.delete(schema.teamActivityTypeSubtypes).where(eq(schema.teamActivityTypeSubtypes.id, extra!.id))
    const after = await call<DemoSummary>(ids.rep, 'GET', `/${made.json.data.id}`)
    expect([after.json.data.subtypeId, after.json.data.subtypeName]).toEqual([null, 'Workshop'])
  })

  it('starts from the activity\'s own Subtype when planned from an activity', async () => {
    const [activity] = await testDb.insert(schema.activities).values({
      userId: ids.rep, teamId: ids.team, activityTypeId: ids.demoType, title: 'Initech walkthrough', status: 'submitted',
      startDatetime: new Date('2027-02-03T15:00:00.000Z'), endDatetime: new Date('2027-02-03T15:45:00.000Z'), effortHours: '0.75',
      subtypeId: ids.executive, subtypeName: 'Executive Demo',
    }).returning()
    const link = await call<DemoActivityLink>(ids.rep, 'GET', `/activity/${activity!.id}`)
    expect(link.json.data.subtypeId).toBe(ids.executive)
  })

  it('shows the linked activity\'s Subtype over its own, to a teammate only once the activity is submitted', async () => {
    const [activity] = await testDb.insert(schema.activities).values({
      userId: ids.rep, teamId: ids.team, activityTypeId: ids.demoType, title: 'Globex walkthrough', status: 'draft',
      startDatetime: new Date('2027-02-04T15:00:00.000Z'), endDatetime: new Date('2027-02-04T15:45:00.000Z'), effortHours: '0.75',
    }).returning()
    const made = await call<DemoSummary>(ids.rep, 'POST', '', plan({ activityId: activity!.id, subtypeId: ids.technical }))
    expect(made.json.data).toMatchObject({ subtypeId: ids.technical, subtypeFromActivity: false })
    // The Subtype is then set on the activity: the demo shows that one.
    await testDb.update(schema.activities).set({ subtypeId: ids.executive, subtypeName: 'Executive Demo' }).where(eq(schema.activities.id, activity!.id))
    const mine = await call<DemoSummary>(ids.rep, 'GET', `/${made.json.data.id}`)
    expect(mine.json.data).toMatchObject({ subtypeId: ids.executive, subtypeName: 'Executive Demo', subtypeFromActivity: true })
    const theirs = await call<DemoSummary>(ids.peer, 'GET', `/${made.json.data.id}`)
    expect(theirs.json.data).toMatchObject({ subtypeId: ids.technical, subtypeFromActivity: false })
    await testDb.update(schema.activities).set({ status: 'submitted' }).where(eq(schema.activities.id, activity!.id))
    const after = await call<DemoSummary>(ids.peer, 'GET', `/${made.json.data.id}`)
    expect(after.json.data).toMatchObject({ subtypeName: 'Executive Demo', subtypeFromActivity: true })
  })
})

describe('a Demo Template\'s Subtype', () => {
  it('is kept by name, trimmed, and cleared with null', async () => {
    const made = await call<DemoTemplate>(ids.rep, 'POST', '/templates', { scope: 'personal', name: 'Executive first look', subtypeName: ' Executive Demo ' })
    expect([made.status, made.json.data.subtypeName]).toEqual([201, 'Executive Demo'])
    const plain = await call<DemoTemplate>(ids.rep, 'POST', '/templates', { scope: 'personal', name: 'No subtype' })
    expect(plain.json.data.subtypeName).toBeNull()
    const renamed = await call<DemoTemplate>(ids.rep, 'PATCH', `/templates/${made.json.data.id}`, { name: 'Executive look' })
    expect(renamed.json.data.subtypeName).toBe('Executive Demo')
    const cleared = await call<DemoTemplate>(ids.rep, 'PATCH', `/templates/${made.json.data.id}`, { subtypeName: null })
    expect(cleared.json.data.subtypeName).toBeNull()
    expect((await call(ids.rep, 'POST', '/templates', { scope: 'personal', name: 'Too long', subtypeName: 'x'.repeat(201) })).status).toBe(400)
  })
})
