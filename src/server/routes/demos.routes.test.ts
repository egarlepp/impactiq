// Demos, phase 3 (v1.492.0), against pglite: the Demos page's routes. Planning
// a demo, the plan it opens with, and who may see or change it.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoDetail, DemoPlanningOptions, DemoSummary } from '../../shared/demoRecord.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { rep: '', peer: '', leader: '', otherLeader: '', outsider: '', admin: '', team: '', otherTeam: '', vault: '', shield: '', draft: '', foreign: '', pain: '' }

async function call<T = unknown>(as: string, method: string, path: string, body?: unknown) {
  actingAs = as
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

async function setDemos(enabled: boolean) {
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled })
}

async function user(name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const [row] = await testDb.insert(schema.users).values({
    oktaId: `okta-${crypto.randomUUID()}`, email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, displayName: name, ...extra,
  }).returning()
  return row!.id
}

const step = (productId: string, position: number, title: string, durationMinutes: number, role: 'opening' | 'core' | 'closing' = 'core', optional = false) =>
  ({ productId, position, title, durationMinutes, role, optional })

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  const [otherTeam] = await testDb.insert(schema.teams).values({ name: 'Other Team', slug: `other-${crypto.randomUUID()}` }).returning()
  ids.team = team!.id
  ids.otherTeam = otherTeam!.id
  ids.rep = await user('Rep One')
  ids.peer = await user('Rep Two')
  ids.leader = await user('Lead One')
  ids.otherLeader = await user('Lead Two')
  ids.outsider = await user('No Team')
  ids.admin = await user('App Admin', { isAppAdmin: true })
  await testDb.insert(schema.teamMembers).values([
    { teamId: ids.team, userId: ids.rep, role: 'contributor' },
    { teamId: ids.team, userId: ids.peer, role: 'contributor' },
    { teamId: ids.team, userId: ids.leader, role: 'leader' },
    { teamId: ids.otherTeam, userId: ids.otherLeader, role: 'leader' },
  ])
  // Migration 0194 grants the page to every role.
  const grants = await testDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.pageKey, 'demos'))
  expect(grants.filter((g) => g.hasAccess).map((g) => g.role).sort()).toEqual(['contributor', 'leader', 'team_admin'])

  const product = async (name: string, demoStatus: 'draft' | 'published', teamId: string, closingQuestion = '') => {
    const [row] = await testDb.insert(schema.products).values({ name, demoStatus, closingQuestion }).returning()
    await testDb.insert(schema.productTeams).values({ productId: row!.id, teamId })
    return row!.id
  }
  ids.vault = await product('Acme Vault', 'published', ids.team, 'Does this cover what you need to restore?')
  ids.shield = await product('Acme Shield', 'published', ids.team)
  ids.draft = await product('Acme Draft', 'draft', ids.team)
  ids.foreign = await product('Acme Elsewhere', 'published', ids.otherTeam)
  await testDb.insert(schema.demoSteps).values([
    step(ids.vault, 0, 'Vault welcome', 5, 'opening'),
    step(ids.vault, 1, 'Vault restore', 10),
    step(ids.vault, 2, 'Vault reports', 10, 'core', true),
    step(ids.vault, 3, 'Vault close', 5, 'closing'),
    step(ids.shield, 0, 'Shield welcome', 5, 'opening'),
    step(ids.shield, 1, 'Shield policies', 10),
  ])
  await testDb.insert(schema.demoDiscoveryQuestions).values({
    productId: ids.vault, position: 0, question: 'How do you restore today?',
    options: [{ label: 'By hand', impactType: 'warn', impactText: 'Lead with restore' }, { label: 'Scripted', impactType: 'ok', impactText: '' }],
  })
  await testDb.insert(schema.demoObjections).values({ productId: ids.shield, position: 0, question: 'Too costly?', answer: 'Priced per site.' })
  await testDb.insert(schema.demoCompetitorCards).values({ productId: ids.vault, position: 0, competitor: 'Globex', points: [{ headline: 'Faster restore', detail: '' }] })
  const [pain] = await testDb.insert(schema.demoPains).values({ label: 'Slow restores' }).returning()
  ids.pain = pain!.id
  await testDb.insert(schema.demoRoles).values({ label: 'CISO', groupLabel: 'Security' })

  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await setDemos(true)
})

describe('the Demos page gate', () => {
  it('refuses every route while Demos is off', async () => {
    await setDemos(false)
    for (const [method, path, body] of [
      ['GET', '', undefined],
      ['GET', `/options?teamId=${ids.team}`, undefined],
      ['POST', '', { teamId: ids.team, title: 'Initech', productIds: [ids.vault] }],
      ['GET', `/${crypto.randomUUID()}`, undefined],
      ['PATCH', `/${crypto.randomUUID()}`, { title: 'Initech' }],
      ['DELETE', `/${crypto.randomUUID()}`, undefined],
    ] as const) {
      const res = await call(ids.rep, method, path, body)
      expect([method, path, res.status, res.json.error]).toEqual([method, path, 409, 'errors.demos.disabled'])
    }
    await setDemos(true)
  })

  it('needs the demos page key', async () => {
    expect((await call(ids.outsider, 'GET', '')).status).toBe(403)
    await testDb.update(schema.rolePermissions).set({ hasAccess: false })
      .where(eq(schema.rolePermissions.pageKey, 'demos'))
    expect((await call(ids.rep, 'GET', '')).status).toBe(403)
    expect((await call(ids.leader, 'GET', '')).status).toBe(403)
    expect((await call(ids.admin, 'GET', '')).status).toBe(200)
    await testDb.update(schema.rolePermissions).set({ hasAccess: true })
      .where(eq(schema.rolePermissions.pageKey, 'demos'))
    expect((await call(ids.rep, 'GET', '')).status).toBe(200)
  })
})

describe('planning options', () => {
  it('offers the team\'s published products with their steps, plus roles and pains', async () => {
    const res = await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)
    expect(res.status).toBe(200)
    expect(res.json.data.products.map((p) => p.name)).toEqual(['Acme Shield', 'Acme Vault'])
    expect(res.json.data.products[1]!.steps.map((s) => s.title)).toEqual(['Vault welcome', 'Vault restore', 'Vault reports', 'Vault close'])
    expect(res.json.data.roles.map((r) => r.label)).toEqual(['CISO'])
    expect(res.json.data.pains.map((p) => p.label)).toEqual(['Slow restores'])
  })

  it('refuses a team the caller is not on', async () => {
    expect((await call(ids.rep, 'GET', `/options?teamId=${ids.otherTeam}`)).status).toBe(403)
    expect((await call(ids.rep, 'GET', '/options?teamId=nope')).status).toBe(400)
  })
})

describe('planning a demo', () => {
  let demoId = ''

  it('saves the demo with its products in the order chosen', async () => {
    const res = await call<DemoSummary>(ids.rep, 'POST', '', {
      teamId: ids.team, title: '  Initech  ', productIds: [ids.shield, ids.vault, ids.shield], meetingMinutes: 30,
      scheduledStart: '2027-01-12T15:00:00.000Z', painId: ids.pain, roles: [' CISO ', 'ciso', 'Backup admin', ''],
      expectedOutcomes: ['other', 'evaluation'], expectedOutcomeOther: ' A workshop ', notes: 'Bring the restore story.',
    })
    expect(res.status).toBe(201)
    demoId = res.json.data.id
    expect(res.json.data).toMatchObject({
      title: 'Initech', status: 'planned', ownerName: 'Rep One', isOwner: true, meetingMinutes: 30,
      scheduledStart: '2027-01-12T15:00:00.000Z', painLabel: 'Slow restores', roles: ['CISO', 'Backup admin'],
      expectedOutcomes: ['evaluation', 'other'], expectedOutcomeOther: 'A workshop',
    })
    expect(res.json.data.products.map((p) => p.name)).toEqual(['Acme Shield', 'Acme Vault'])
  })

  it('refuses a draft product, another team\'s product, an unknown pain and bad input', async () => {
    const plan = (extra: Record<string, unknown>) => call(ids.rep, 'POST', '', { teamId: ids.team, title: 'Initech', productIds: [ids.vault], ...extra })
    expect((await plan({ productIds: [ids.draft] })).json.error).toBe('errors.demos.product_not_available')
    expect((await plan({ productIds: [ids.foreign] })).json.error).toBe('errors.demos.product_not_available')
    expect((await plan({ painId: crypto.randomUUID() })).json.error).toBe('errors.demos.pain_not_found')
    expect((await plan({ title: '  ' })).json.error).toBe('errors.demos.demo_invalid')
    expect((await plan({ productIds: [] })).status).toBe(400)
    expect((await plan({ meetingMinutes: 5 })).status).toBe(400)
    expect((await plan({ scheduledStart: 'tomorrow' })).status).toBe(400)
    expect((await plan({ expectedOutcomes: ['world peace'] })).status).toBe(400)
    expect((await plan({ teamId: ids.otherTeam })).status).toBe(403)
  })

  it('opens with a plan fitted to the meeting and the content to prepare from', async () => {
    const res = await call<DemoDetail>(ids.rep, 'GET', `/${demoId}`)
    expect(res.status).toBe(200)
    const d = res.json.data
    // 30 minutes keeps 5 for questions. Shield opens and Vault closes (10), which leaves room for one 10 minute step.
    expect(d.plan).toMatchObject({ meetingMinutes: 30, reserveMinutes: 5, budgetMinutes: 25, plannedMinutes: 20 })
    expect(d.plan.steps.map((s) => s.title)).toEqual(['Shield welcome', 'Shield policies', 'Vault close'])
    expect(d.plan.cut.map((c) => [c.step.title, c.reason])).toEqual([['Vault welcome', 'duplicate'], ['Vault restore', 'time'], ['Vault reports', 'time']])
    expect(d.discovery.map((q) => q.question)).toEqual(['How do you restore today?'])
    expect(d.objections.map((o) => o.question)).toEqual(['Too costly?'])
    expect(d.competitors.map((c) => c.competitor)).toEqual(['Globex'])
    expect(d.closingQuestions).toEqual([{ productId: ids.vault, productName: 'Acme Vault', question: 'Does this cover what you need to restore?' }])
  })

  it('shows a demo to its owner, their leader and an App Admin only', async () => {
    expect((await call(ids.leader, 'GET', `/${demoId}`)).status).toBe(200)
    expect((await call(ids.admin, 'GET', `/${demoId}`)).status).toBe(200)
    expect((await call<DemoDetail>(ids.leader, 'GET', `/${demoId}`)).json.data.isOwner).toBe(false)
    expect((await call(ids.peer, 'GET', `/${demoId}`)).status).toBe(404)
    expect((await call(ids.otherLeader, 'GET', `/${demoId}`)).status).toBe(404)
    expect((await call(ids.rep, 'GET', '/not-an-id')).status).toBe(404)
  })

  it('lists a person\'s own demos, and a team\'s demos to its leaders', async () => {
    const mine = await call<DemoSummary[]>(ids.rep, 'GET', '')
    expect(mine.json.data.map((d) => d.title)).toEqual(['Initech'])
    expect(mine.json.meta['canSeeTeam']).toBe(false)
    expect((await call<DemoSummary[]>(ids.peer, 'GET', '')).json.data).toEqual([])
    expect((await call(ids.rep, 'GET', '?scope=team')).status).toBe(403)
    const led = await call<DemoSummary[]>(ids.leader, 'GET', '?scope=team')
    expect(led.json.data.map((d) => [d.title, d.ownerName])).toEqual([['Initech', 'Rep One']])
    expect(led.json.meta['canSeeTeam']).toBe(true)
    expect((await call<DemoSummary[]>(ids.otherLeader, 'GET', '?scope=team')).json.data).toEqual([])
    expect((await call<DemoSummary[]>(ids.admin, 'GET', '?scope=team')).json.data).toHaveLength(1)
  })

  it('lets only the owner change it, and only the fields sent', async () => {
    expect((await call(ids.leader, 'PATCH', `/${demoId}`, { title: 'Mine now' })).status).toBe(403)
    expect((await call(ids.peer, 'PATCH', `/${demoId}`, { title: 'Mine now' })).status).toBe(404)
    const res = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { meetingMinutes: null, expectedOutcomes: ['evaluation'], productIds: [ids.vault] })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({ title: 'Initech', meetingMinutes: null, painLabel: 'Slow restores', expectedOutcomes: ['evaluation'], expectedOutcomeOther: '' })
    expect(res.json.data.products.map((p) => p.name)).toEqual(['Acme Vault'])
    // With no meeting length nothing is cut for time.
    const plan = (await call<DemoDetail>(ids.rep, 'GET', `/${demoId}`)).json.data.plan
    expect(plan.steps).toHaveLength(4)
    expect(plan.cut).toEqual([])
    expect((await call(ids.rep, 'PATCH', `/${demoId}`, { productIds: [ids.vault, ids.draft] })).json.error).toBe('errors.demos.product_not_available')
  })

  it('keeps a retired product and a deleted pain\'s label on a demo already planned', async () => {
    await testDb.update(schema.products).set({ demoStatus: 'retired' }).where(eq(schema.products.id, ids.vault))
    await testDb.delete(schema.demoPains).where(eq(schema.demoPains.id, ids.pain))
    const kept = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { productIds: [ids.vault, ids.shield], notes: 'Second call' })
    expect(kept.status).toBe(200)
    expect(kept.json.data).toMatchObject({ painId: null, painLabel: 'Slow restores', notes: 'Second call' })
    expect(kept.json.data.products.map((p) => p.name)).toEqual(['Acme Vault', 'Acme Shield'])
    const options = await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)
    expect(options.json.data.products.map((p) => p.name)).toEqual(['Acme Shield'])
    const cleared = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { painId: null })
    expect(cleared.json.data.painLabel).toBeNull()
  })

  it('refuses changes once the demo is no longer planned', async () => {
    await testDb.update(schema.demos).set({ status: 'completed' }).where(eq(schema.demos.id, demoId))
    const res = await call(ids.rep, 'PATCH', `/${demoId}`, { title: 'Too late' })
    expect([res.status, res.json.error]).toEqual([409, 'errors.demos.demo_not_editable'])
  })

  it('lets only the owner delete it', async () => {
    expect((await call(ids.leader, 'DELETE', `/${demoId}`)).status).toBe(403)
    expect((await call(ids.rep, 'DELETE', `/${demoId}`)).status).toBe(200)
    expect((await call(ids.rep, 'GET', `/${demoId}`)).status).toBe(404)
    expect(await testDb.select().from(schema.demoProducts).where(eq(schema.demoProducts.demoId, demoId))).toEqual([])
  })
})
