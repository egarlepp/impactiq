// Demos, phase 3 (v1.492.0), against pglite: the Demos page's routes. Planning
// a demo, the plan it opens with, and who may see or change it.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { and, eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoLibraryProduct } from '../../shared/demoLibrary.js'
import type { DocSearchHit } from '../../shared/docSources.js'
import type { DemoActivityLink, DemoDetail, DemoNoteRef, DemoPlanningOptions, DemoSummary } from '../../shared/demoRecord.js'
import type { DemoCrmSnapshot } from '../../shared/demoPlanPage.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

// v1.578.0: whether a CRM is connected decides if a demo's company must be a CRM record.
const crm = vi.hoisted(() => ({ connected: false }))
vi.mock('../services/demos/crmConnected.js', () => ({ isDemoCrmConnected: async () => crm.connected }))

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
  // The base library questions every install starts with (migration 0225) are not what these tests are about.
  await testDb.delete(schema.demoOpenQuestions)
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
  // Only this test's persona, not the base library the migrations add.
  await testDb.delete(schema.demoRoles)
  await testDb.insert(schema.demoRoles).values({ label: 'CISO', groupLabel: 'Security', goals: 'Pass the audit', frustrations: 'Vague answers' })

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
      ['POST', '', { teamId: ids.team, title: 'Initech', noDeal: true, productIds: [ids.vault] }],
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
    // The domains a meeting's invitees are sorted by: never empty for a caller with an email.
    expect(res.json.data.internalDomains.length).toBeGreaterThan(0)
  })

  it('refuses a team the caller is not on', async () => {
    expect((await call(ids.rep, 'GET', `/options?teamId=${ids.otherTeam}`)).status).toBe(403)
    expect((await call(ids.rep, 'GET', '/options?teamId=nope')).status).toBe(400)
  })
})

describe('the Demo Library', () => {
  it('sends the team\'s published products with all of their demo content', async () => {
    const [everywhere] = await testDb.insert(schema.demoRescueAnswers).values({ question: 'Does it work offline?', answer: 'Yes, it syncs later.', keywords: ['offline'] }).returning()
    const [shieldOnly] = await testDb.insert(schema.demoRescueAnswers).values({ question: 'Which policies ship?', answer: 'Forty templates.', allProducts: false }).returning()
    await testDb.insert(schema.demoRescueAnswerProducts).values({ answerId: shieldOnly!.id, productId: ids.shield })
    // Its products were deleted: kept, but offered for no product.
    const [orphan] = await testDb.insert(schema.demoRescueAnswers).values({ question: 'Left behind?', answer: 'Not offered.', allProducts: false }).returning()

    // Script libraries (v1.543.0): approved items for every product or naming the product; value statements name their pains.
    const [pain] = await testDb.insert(schema.demoPains).values({ label: 'Restores take days' }).returning()
    const [value] = await testDb.insert(schema.demoValueStatements).values({ statement: 'A restore takes minutes.', kind: 'technology', allProducts: false }).returning()
    await testDb.insert(schema.demoValueStatementProducts).values({ valueId: value!.id, productId: ids.vault })
    await testDb.insert(schema.demoValueStatementLinks).values([{ valueId: value!.id, painId: pain!.id }, { valueId: value!.id, outcomeKey: 'evaluation' }])
    await testDb.insert(schema.demoValueStatements).values({ statement: 'Waiting for approval.', approvedAt: null })
    await testDb.insert(schema.demoStories).values({ title: 'A first pilot', result: 'Two more teams joined.' })
    const [shieldQuestion] = await testDb.insert(schema.demoOpenQuestions).values({ question: 'Who reviews alerts today?', groupLabel: 'Use', allProducts: false }).returning()
    await testDb.insert(schema.demoOpenQuestionProducts).values({ questionId: shieldQuestion!.id, productId: ids.shield })

    const res = await call<DemoLibraryProduct[]>(ids.rep, 'GET', `/library?teamId=${ids.team}`)
    expect(res.status).toBe(200)
    expect(res.json.data.map((p) => p.name)).toEqual(['Acme Shield', 'Acme Vault'])
    const vault = res.json.data.find((p) => p.id === ids.vault)!
    const shield = res.json.data.find((p) => p.id === ids.shield)!
    // Every step, optional ones included: the library is not cut to a meeting.
    expect(vault.steps.map((s) => s.title)).toEqual(['Vault welcome', 'Vault restore', 'Vault reports', 'Vault close'])
    expect(vault.closingQuestion).toBe('Does this cover what you need to restore?')
    expect(vault.discovery.map((q) => q.question)).toEqual(['How do you restore today?'])
    expect(vault.competitors.map((c) => c.competitor)).toEqual(['Globex'])
    expect(vault.objections).toEqual([])
    expect(shield.objections.map((o) => o.question)).toEqual(['Too costly?'])
    expect(vault.rescue.map((r) => r.id)).toEqual([everywhere!.id])
    expect(shield.rescue.map((r) => r.id).sort()).toEqual([everywhere!.id, shieldOnly!.id].sort())
    expect(res.json.data.flatMap((p) => p.rescue).some((r) => r.id === orphan!.id)).toBe(false)
    expect(vault.valueStatements).toEqual([{ id: value!.id, statement: 'A restore takes minutes.', kind: 'technology', outcomeKeys: ['evaluation'], painLabels: ['Restores take days'], outcomeLabels: [] }])
    expect(shield.valueStatements).toEqual([])
    expect(vault.stories.map((x) => x.title)).toEqual(['A first pilot'])
    expect(shield.stories.map((x) => x.title)).toEqual(['A first pilot'])
    expect(vault.openQuestions).toEqual([])
    expect(shield.openQuestions.map((q) => [q.groupLabel, q.question])).toEqual([['Use', 'Who reviews alerts today?']])
    await testDb.delete(schema.demoRescueAnswers)
    await testDb.delete(schema.demoValueStatements)
    await testDb.delete(schema.demoStories)
    await testDb.delete(schema.demoOpenQuestions)
    await testDb.delete(schema.demoPains).where(eq(schema.demoPains.id, pain!.id))
  })

  it('refuses a team the caller is not on, a bad team id, and everything while Demos is off', async () => {
    expect((await call(ids.rep, 'GET', `/library?teamId=${ids.otherTeam}`)).status).toBe(403)
    expect((await call(ids.rep, 'GET', '/library?teamId=nope')).status).toBe(400)
    expect((await call(ids.rep, 'GET', '/library')).status).toBe(400)
    expect((await call(ids.outsider, 'GET', `/library?teamId=${ids.team}`)).status).toBe(403)
    const other = await call<DemoLibraryProduct[]>(ids.otherLeader, 'GET', `/library?teamId=${ids.otherTeam}`)
    expect(other.json.data.map((p) => p.name)).toEqual(['Acme Elsewhere'])
    await setDemos(false)
    expect((await call(ids.rep, 'GET', `/library?teamId=${ids.team}`)).json.error).toBe('errors.demos.disabled')
    await setDemos(true)
  })

  it('says which products have copied documentation and searches it for the team\'s published products only', async () => {
    const source = async (name: string, productId: string | null, body: string) => {
      const [src] = await testDb.insert(schema.docSources).values({ name, location: 'acme/docs', allProducts: productId === null, enabled: true, pageCount: 1 }).returning()
      if (productId) await testDb.insert(schema.docSourceProducts).values({ sourceId: src!.id, productId })
      const [page] = await testDb.insert(schema.docPages).values({
        sourceId: src!.id, path: `${name}.md`, url: `https://example.com/${encodeURIComponent(name)}`, title: `${name} guide`, revision: 'r1', bytes: body.length, fetchedAt: new Date(),
      }).returning()
      await testDb.insert(schema.docChunks).values({ pageId: page!.id, sourceId: src!.id, position: 0, heading: 'Zephyr retention', body })
    }
    await source('Vault docs', ids.vault, 'Vault keeps zephyr backups for thirty days.')
    await source('Draft docs', ids.draft, 'The draft product keeps zephyr backups for one day.')
    await source('Foreign docs', ids.foreign, 'Another team keeps zephyr backups for a year.')
    const library = async () => new Map((await call<DemoLibraryProduct[]>(ids.rep, 'GET', `/library?teamId=${ids.team}`)).json.data.map((p) => [p.id, p.docs]))
    expect([...(await library()).entries()].sort()).toEqual([[ids.shield, false], [ids.vault, true]].sort())

    const docs = (as: string, query: string) => call<DocSearchHit[]>(as, 'GET', `/library/docs?${query}`)
    const one = await docs(ids.rep, `teamId=${ids.team}&productId=${ids.vault}&q=zephyr`)
    expect(one.status).toBe(200)
    expect(one.json.data.map((h) => h.sourceName)).toEqual(['Vault docs'])
    expect(one.json.data[0]!.snippet).toContain('⟦zephyr⟧')
    // Without a product: every published product of the team, and nothing of a draft or another team's product.
    expect((await docs(ids.rep, `teamId=${ids.team}&q=zephyr`)).json.data.map((h) => h.sourceName)).toEqual(['Vault docs'])
    expect((await docs(ids.rep, `teamId=${ids.team}&productId=${ids.shield}&q=zephyr`)).json.data).toEqual([])
    expect((await docs(ids.rep, `teamId=${ids.team}&productId=${ids.draft}&q=zephyr`)).status).toBe(404)
    expect((await docs(ids.rep, `teamId=${ids.team}&productId=${ids.foreign}&q=zephyr`)).status).toBe(404)
    expect((await docs(ids.rep, `teamId=${ids.otherTeam}&q=zephyr`)).status).toBe(403)
    expect((await docs(ids.rep, `teamId=${ids.team}&q=`)).status).toBe(400)
    expect((await docs(ids.rep, `teamId=${ids.team}&productId=nope&q=zephyr`)).status).toBe(400)

    // A source for every product covers them all.
    await source('Platform docs', null, 'Every product signs in with single sign-on.')
    expect([...(await library()).values()]).toEqual([true, true])
    expect((await docs(ids.rep, `teamId=${ids.team}&productId=${ids.shield}&q=single sign-on`)).json.data.map((h) => h.sourceName)).toEqual(['Platform docs'])
    await testDb.delete(schema.docSources)
  })
})

describe('planning a demo', () => {
  let demoId = ''

  it('saves the demo with its products in the order chosen', async () => {
    const res = await call<DemoSummary>(ids.rep, 'POST', '', {
      teamId: ids.team, title: '  Initech  ', noDeal: true, productIds: [ids.shield, ids.vault, ids.shield], meetingMinutes: 30,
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
    const plan = (extra: Record<string, unknown>) => call(ids.rep, 'POST', '', { teamId: ids.team, title: 'Initech', noDeal: true, productIds: [ids.vault], ...extra })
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
    // The persona profile (v1.540.0): CISO has one; "Backup admin" is typed, so it has none.
    expect(d.personas.map((p) => [p.label, p.goals, p.context, p.frustrations])).toEqual([['CISO', 'Pass the audit', '', 'Vague answers']])
    expect(d.closingQuestions).toEqual([{ productId: ids.vault, productName: 'Acme Vault', question: 'Does this cover what you need to restore?' }])
  })

  it('shows a demo to its owner, their team and an App Admin only', async () => {
    expect((await call(ids.leader, 'GET', `/${demoId}`)).status).toBe(200)
    expect((await call(ids.admin, 'GET', `/${demoId}`)).status).toBe(200)
    expect((await call<DemoDetail>(ids.leader, 'GET', `/${demoId}`)).json.data.isOwner).toBe(false)
    // Teammates see each other's demos (v1.495.0); another team does not.
    expect((await call<DemoDetail>(ids.peer, 'GET', `/${demoId}`)).json.data.isOwner).toBe(false)
    expect((await call(ids.otherLeader, 'GET', `/${demoId}`)).status).toBe(404)
    expect((await call(ids.rep, 'GET', '/not-an-id')).status).toBe(404)
  })

  it('lists a person\'s own demos, and a team\'s demos to everyone on it', async () => {
    const mine = await call<DemoSummary[]>(ids.rep, 'GET', '')
    expect(mine.json.data.map((d) => d.title)).toEqual(['Initech'])
    expect([mine.json.meta['canSeeTeam'], mine.json.meta['isLeader']]).toEqual([true, false])
    expect((await call<DemoSummary[]>(ids.peer, 'GET', '')).json.data).toEqual([])
    expect((await call<DemoSummary[]>(ids.peer, 'GET', '?scope=team')).json.data.map((d) => [d.title, d.isOwner])).toEqual([['Initech', false]])
    const led = await call<DemoSummary[]>(ids.leader, 'GET', '?scope=team')
    expect(led.json.data.map((d) => [d.title, d.ownerName])).toEqual([['Initech', 'Rep One']])
    expect([led.json.meta['canSeeTeam'], led.json.meta['isLeader']]).toEqual([true, true])
    expect((await call<DemoSummary[]>(ids.otherLeader, 'GET', '?scope=team')).json.data).toEqual([])
    expect((await call<DemoSummary[]>(ids.admin, 'GET', '?scope=team')).json.data).toHaveLength(1)
  })

  it('lets only the owner change it, and only the fields sent', async () => {
    expect((await call(ids.leader, 'PATCH', `/${demoId}`, { title: 'Mine now' })).status).toBe(403)
    expect((await call(ids.peer, 'PATCH', `/${demoId}`, { title: 'Mine now' })).status).toBe(403)
    expect((await call(ids.otherLeader, 'PATCH', `/${demoId}`, { title: 'Mine now' })).status).toBe(404)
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

  it('keeps names for the roles on the call and the people added to our side', async () => {
    const res = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, {
      customerPeople: [{ name: ' Dana Lee ', role: 'ciso' }, { name: 'Dana Lee', role: 'CISO' }, { name: 'Kim Park', role: 'CFO' }, { name: 'Sam Ortiz', role: 'Backup admin' }],
      internalPeople: [{ name: 'Robin Vale', role: ' Product Manager ' }, { name: ' ', role: 'Nobody' }],
    })
    expect(res.status).toBe(200)
    // A name for a role the demo does not list is dropped; the role is spelled like the demo's own.
    expect(res.json.data.customerPeople).toEqual([{ name: 'Dana Lee', role: 'CISO' }, { name: 'Sam Ortiz', role: 'Backup admin' }])
    expect(res.json.data.internalPeople).toEqual([{ name: 'Robin Vale', role: 'Product Manager' }])
    // Taking a role off the demo takes its names with it; the rest are untouched.
    const fewer = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { roles: ['CISO'] })
    expect(fewer.json.data.customerPeople).toEqual([{ name: 'Dana Lee', role: 'CISO' }])
    expect(fewer.json.data.internalPeople).toEqual([{ name: 'Robin Vale', role: 'Product Manager' }])
    // With no linked activity there is no CRM record and so no Rep.
    expect(fewer.json.data.crm).toBeNull()
  })

  it('keeps partners and who presents each product, only for people and products on the demo', async () => {
    const before = await call<DemoSummary>(ids.rep, 'GET', `/${demoId}`)
    // Never chosen: null, which means the owner presents every product.
    expect(before.json.data.presenters).toBeNull()
    expect(before.json.data.partnerPeople).toEqual([])
    const res = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, {
      partnerPeople: [{ name: 'Lena Ortiz', role: ' Reseller ' }, { name: 'lena ortiz', role: '' }],
      presenters: [
        { productId: ids.vault, kind: 'owner', name: '' },
        { productId: ids.vault, kind: 'partner', name: 'lena ortiz' },
        { productId: ids.vault, kind: 'internal', name: 'Not On The List' },
        { productId: ids.shield, kind: 'owner', name: '' },
      ],
    })
    expect(res.status).toBe(200)
    expect(res.json.data.partnerPeople).toEqual([{ name: 'Lena Ortiz', role: 'Reseller' }])
    expect(res.json.data.presenters).toEqual([
      { productId: ids.vault, kind: 'owner', name: '' },
      { productId: ids.vault, kind: 'partner', name: 'Lena Ortiz' },
    ])
    // Taking yourself off every product is kept as an empty list, not turned back into the default.
    const none = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { presenters: [] })
    expect(none.json.data.presenters).toEqual([])
    const options = await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)
    expect(options.json.data).toHaveProperty('you')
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

describe('a demo planned from an activity', () => {
  let activityId = ''
  let demoId = ''

  beforeAll(async () => {
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: ids.team, name: 'Demo', sortOrder: 1, isDemoType: true }).returning()
    const [activity] = await testDb.insert(schema.activities).values({
      userId: ids.rep, teamId: ids.team, activityTypeId: type!.id, title: 'Globex walkthrough', status: 'submitted',
      startDatetime: new Date('2027-02-03T15:00:00.000Z'), endDatetime: new Date('2027-02-03T15:45:00.000Z'), effortHours: '0.75',
      crmWhatId: 'OPP-9', crmWhatType: 'Opportunity', crmWhatName: 'Globex renewal', crmAccountName: 'Globex', crmOppOwnerName: 'Jordan Reyes',
      salesStage: 'Evaluation', forecastCategory: 'Best Case',
      attendees: [{ name: 'Priya Raman', email: 'priya@globex.example' }, { name: 'Sam Ortiz', email: 'sam@example.com' }],
    }).returning()
    activityId = activity!.id
  })

  it('offers the activity\'s name, time and length to its owner only', async () => {
    const res = await call<DemoActivityLink>(ids.rep, 'GET', `/activity/${activityId}`)
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({
      activityId, teamId: ids.team, title: 'Globex walkthrough', scheduledStart: '2027-02-03T15:00:00.000Z', meetingMinutes: 45, subtypeId: null, demoId: null,
    })
    // Everything the left column shows: the company, the deal's stage and forecast, and who is on the invite,
    // split by the caller's own email domain while no internal domains are set.
    expect(res.json.data.details).toMatchObject({
      typeName: 'Demo', status: 'submitted', effortHours: 0.75, companyName: 'Globex', isPrivateMeeting: false,
      crm: { type: 'Opportunity', id: 'OPP-9', name: 'Globex renewal', accountName: 'Globex', salesStage: 'Evaluation', forecastCategory: 'Best Case', ownerName: 'Jordan Reyes' },
      invitees: [
        { name: 'Priya Raman', email: 'priya@globex.example', internal: false, addedInImpactIQ: false },
        { name: 'Sam Ortiz', email: 'sam@example.com', internal: true, addedInImpactIQ: false },
      ],
    })
    expect((await call(ids.leader, 'GET', `/activity/${activityId}`)).status).toBe(404)
    expect((await call(ids.rep, 'GET', '/activity/not-an-id')).status).toBe(404)
  })

  it('refuses an activity that is someone else\'s or in another team', async () => {
    const body = { title: 'Globex', noDeal: true, productIds: [ids.shield], activityId }
    expect((await call(ids.peer, 'POST', '/', { ...body, teamId: ids.team })).json.error).toBe('errors.demos.activity_not_available')
    expect((await call(ids.admin, 'POST', '/', { ...body, teamId: ids.otherTeam, productIds: [ids.foreign] })).json.error).toBe('errors.demos.activity_not_available')
  })

  it('plans one demo per activity and points back to it', async () => {
    const res = await call<DemoSummary>(ids.rep, 'POST', '/', { teamId: ids.team, title: 'Globex', noDeal: true, productIds: [ids.shield], activityId, meetingMinutes: 45 })
    expect(res.status).toBe(201)
    expect(res.json.data.activityId).toBe(activityId)
    demoId = res.json.data.id
    expect((await call<DemoActivityLink>(ids.rep, 'GET', `/activity/${activityId}`)).json.data.demoId).toBe(demoId)
    // The record the demo is for and the Rep (the Opportunity's owner) come from the linked activity.
    expect(res.json.data.crm).toEqual({
      whatType: 'Opportunity', whatName: 'Globex renewal', accountName: 'Globex', repName: 'Jordan Reyes',
      salesStage: 'Evaluation', forecastCategory: 'Best Case', amount: null, closeDate: null, source: 'activity',
    })
    // A demo of an activity never keeps a picked CRM record of its own.
    expect(res.json.data.crmLink).toBeNull()
    const again = await call(ids.rep, 'POST', '/', { teamId: ids.team, title: 'Globex again', noDeal: true, productIds: [ids.shield], activityId })
    expect([again.status, again.json.error, again.json.meta['demoId']]).toEqual([409, 'errors.demos.activity_has_demo', demoId])
  })

  it('adds people picked on the form to the activity only, flagged so Outlook never sees them', async () => {
    const answerId = crypto.randomUUID()
    const res = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, {
      roles: ['Champion'],
      customerPeople: [{ name: 'Priya Raman', role: 'Champion', email: 'priya@globex.example' }, { name: 'Lee Chen', role: 'Champion', email: 'lee@globex.example' }],
      discoveryAnswers: { [answerId]: '  Spreadsheets  ' },
      // Ignored: a demo of an activity takes its record from the activity.
      crmLink: { type: 'Account', id: 'ACC-1', name: 'Someone else' },
    })
    expect(res.status).toBe(200)
    expect(res.json.data.discoveryAnswers).toEqual({ [answerId]: 'Spreadsheets' })
    expect(res.json.data.customerPeople).toContainEqual({ name: 'Lee Chen', role: 'Champion', email: 'lee@globex.example' })
    expect(res.json.data.crm?.whatName).toBe('Globex renewal')
    const [row] = await testDb.select({ attendees: schema.activities.attendees }).from(schema.activities).where(eq(schema.activities.id, activityId))
    expect(row!.attendees).toEqual([
      { name: 'Priya Raman', email: 'priya@globex.example' },
      { name: 'Sam Ortiz', email: 'sam@example.com' },
      { name: 'Lee Chen', email: 'lee@globex.example', addedInImpactIQ: true },
    ])
    const link = (await call<DemoActivityLink>(ids.rep, 'GET', `/activity/${activityId}`)).json.data
    expect(link.details.invitees.at(-1)).toEqual({ name: 'Lee Chen', email: 'lee@globex.example', internal: false, addedInImpactIQ: true })
  })

  it('keeps the demo, without its link, when the activity is deleted', async () => {
    await testDb.delete(schema.activities).where(eq(schema.activities.id, activityId))
    const res = await call<DemoDetail>(ids.rep, 'GET', `/${demoId}`)
    expect(res.status).toBe(200)
    expect(res.json.data.activityId).toBeNull()
  })
})

describe('a demo for a CRM record picked on the form', () => {
  it('keeps the record as picked, with its stage and forecast, and sends the id to the owner only', async () => {
    const crmLink = {
      type: 'Opportunity', id: 'OPP-77', name: 'Initech platform', accountName: 'Initech', accountId: 'ACC-77',
      salesStage: 'Evaluation', forecastCategory: 'Best Case', amount: 84000, closeDate: '2027-01-30', ownerName: 'Dana Whitfield',
    }
    const res = await call<DemoSummary>(ids.rep, 'POST', '/', { teamId: ids.team, title: 'Initech', noDeal: true, productIds: [ids.shield], crmLink })
    expect(res.status).toBe(201)
    expect(res.json.data.crmLink).toEqual(crmLink)
    expect(res.json.data.crm).toEqual({
      whatType: 'Opportunity', whatName: 'Initech platform', accountName: 'Initech', repName: 'Dana Whitfield',
      salesStage: 'Evaluation', forecastCategory: 'Best Case', amount: 84000, closeDate: '2027-01-30', source: 'demo',
    })
    const id = res.json.data.id
    const peer = await call<DemoDetail>(ids.peer, 'GET', `/${id}`)
    if (peer.status === 200) expect(peer.json.data.crmLink).toBeNull()
    // An Account carries no stage or forecast; clearing the record clears it all.
    const account = await call<DemoSummary>(ids.rep, 'PATCH', `/${id}`, { crmLink: { type: 'Account', id: 'ACC-5', name: 'Initech', salesStage: 'Ignored' } })
    expect(account.json.data.crmLink).toMatchObject({ type: 'Account', salesStage: null, forecastCategory: null, amount: null })
    expect((await call<DemoSummary>(ids.rep, 'PATCH', `/${id}`, { crmLink: null })).json.data.crm).toBeNull()
    expect((await call(ids.rep, 'PATCH', `/${id}`, { crmLink: { type: 'Campaign', id: 'C-1', name: 'Spring' } })).status).toBe(400)
  })
})

describe('the deal every demo names (v1.578.0)', () => {
  const activityOn = async (title: string, record: Record<string, unknown>) => {
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: ids.team, name: `Deal ${title}`, sortOrder: 60 }).returning()
    const [activity] = await testDb.insert(schema.activities).values({
      userId: ids.rep, teamId: ids.team, activityTypeId: type!.id, title, status: 'submitted',
      startDatetime: new Date('2027-03-03T15:00:00.000Z'), endDatetime: new Date('2027-03-03T16:00:00.000Z'), effortHours: '1.00', ...record,
    }).returning()
    return activity!.id
  }
  const base = () => ({ teamId: ids.team, title: 'Umbrella', productIds: [ids.shield] })
  const opp = { type: 'Opportunity', id: 'OPP-D1', name: 'Umbrella expansion', accountName: 'Umbrella' }

  it('refuses a new demo with no Opportunity, typed deal or No deal yet, and takes any one of them', async () => {
    const refused = await call(ids.rep, 'POST', '/', base())
    expect([refused.status, refused.json.error]).toEqual([400, 'errors.demos.deal_required'])
    expect((await call(ids.rep, 'POST', '/', { ...base(), dealName: '   ' })).json.error).toBe('errors.demos.deal_required')
    expect((await call(ids.rep, 'POST', '/', { ...base(), crmLink: { type: 'Account', id: 'ACC-D1', name: 'Umbrella' } })).json.error).toBe('errors.demos.deal_required')
    // A company is required too: the title is the company's name.
    expect((await call(ids.rep, 'POST', '/', { ...base(), title: '  ', noDeal: true })).status).toBe(400)
    expect((await call(ids.rep, 'POST', '/', { ...base(), crmLink: opp })).status).toBe(201)
    expect((await call(ids.rep, 'POST', '/', { ...base(), dealName: 'Umbrella pilot' })).status).toBe(201)
    expect((await call(ids.rep, 'POST', '/', { ...base(), noDeal: true })).status).toBe(201)
  })

  it('takes the deal from the activity a demo is planned from, and asks for one when its record is an Account', async () => {
    const onOpp = await activityOn('Umbrella on the Opportunity', { crmWhatId: 'OPP-D2', crmWhatType: 'Opportunity', crmWhatName: 'Umbrella renewal', crmAccountName: 'Umbrella' })
    expect((await call(ids.rep, 'POST', '/', { ...base(), activityId: onOpp })).status).toBe(201)
    const onAccount = await activityOn('Umbrella on the Account', { crmWhatId: 'ACC-D2', crmWhatType: 'Account', crmWhatName: 'Umbrella' })
    // An Opportunity sent with it is not the demo's: the activity's record is.
    expect((await call(ids.rep, 'POST', '/', { ...base(), activityId: onAccount, crmLink: opp })).json.error).toBe('errors.demos.deal_required')
    expect((await call(ids.rep, 'POST', '/', { ...base(), activityId: onAccount, dealName: 'Umbrella pilot' })).status).toBe(201)
  })

  it('refuses a change that leaves a saved demo without a deal', async () => {
    const id = (await call<DemoSummary>(ids.rep, 'POST', '/', { ...base(), dealName: 'Umbrella pilot' })).json.data.id
    expect((await call(ids.rep, 'PATCH', `/${id}`, { dealName: null })).json.error).toBe('errors.demos.deal_required')
    expect((await call(ids.rep, 'PATCH', `/${id}`, { notes: 'Still has its deal' })).status).toBe(200)
    expect((await call<DemoSummary>(ids.rep, 'PATCH', `/${id}`, { dealName: null, crmLink: opp })).json.data.crm?.whatName).toBe('Umbrella expansion')
    expect((await call(ids.rep, 'PATCH', `/${id}`, { crmLink: null })).json.error).toBe('errors.demos.deal_required')
    expect((await call(ids.rep, 'PATCH', `/${id}`, { crmLink: null, noDeal: true })).status).toBe(200)
  })

  it('with a CRM connected, takes the company only from a CRM record, never a typed name', async () => {
    crm.connected = true
    try {
      expect((await call(ids.rep, 'POST', '/', { ...base(), noDeal: true })).json.error).toBe('errors.demos.company_record_required')
      expect((await call(ids.rep, 'POST', '/', { ...base(), dealName: 'Umbrella pilot' })).json.error).toBe('errors.demos.company_record_required')
      const account = { type: 'Account', id: 'ACC-D9', name: 'Umbrella' }
      // An Account at the least, then an Opportunity or No deal yet.
      expect((await call(ids.rep, 'POST', '/', { ...base(), crmLink: account })).json.error).toBe('errors.demos.deal_required')
      const id = (await call<DemoSummary>(ids.rep, 'POST', '/', { ...base(), crmLink: account, noDeal: true })).json.data.id
      expect((await call(ids.rep, 'PATCH', `/${id}`, { crmLink: null })).json.error).toBe('errors.demos.company_record_required')
      expect((await call(ids.rep, 'POST', '/', { ...base(), crmLink: opp })).status).toBe(201)
      // An activity with no record of its own takes the Account picked on the form, and the owner gets it back.
      const bare = await activityOn('Umbrella with no record', {})
      expect((await call(ids.rep, 'POST', '/', { ...base(), activityId: bare, noDeal: true })).json.error).toBe('errors.demos.company_record_required')
      const made = await call<DemoSummary>(ids.rep, 'POST', '/', { ...base(), activityId: bare, noDeal: true, crmLink: account })
      expect(made.status).toBe(201)
      expect(made.json.data.crmLink).toMatchObject({ type: 'Account', id: 'ACC-D9' })
      expect(made.json.data.crm).toMatchObject({ whatType: 'Account', whatName: 'Umbrella', source: 'demo' })
      expect((await call<DemoSummary>(ids.rep, 'PATCH', `/${made.json.data.id}`, { crmLink: opp, noDeal: false })).json.data.crm?.whatName).toBe('Umbrella expansion')
      // An activity with its own record supplies the company.
      const onAccount = await activityOn('Umbrella CRM account', { crmWhatId: 'ACC-D8', crmWhatType: 'Account', crmWhatName: 'Umbrella' })
      expect((await call(ids.rep, 'POST', '/', { ...base(), activityId: onAccount, noDeal: true })).status).toBe(201)
    } finally {
      crm.connected = false
    }
  })

  it('links an activity in the same save, checking the deal against its record', async () => {
    const id = (await call<DemoSummary>(ids.rep, 'POST', '/', { ...base(), crmLink: opp })).json.data.id
    const onAccount = await activityOn('Umbrella link on the Account', { crmWhatId: 'ACC-D3', crmWhatType: 'Account', crmWhatName: 'Umbrella' })
    // The activity's Account replaces the demo's Opportunity, so the demo needs a deal of its own.
    expect((await call(ids.rep, 'PATCH', `/${id}`, { activityId: onAccount })).json.error).toBe('errors.demos.deal_required')
    expect((await call(ids.rep, 'PUT', `/${id}/activity`, { activityId: onAccount })).json.error).toBe('errors.demos.deal_required')
    const linked = await call<DemoSummary>(ids.rep, 'PATCH', `/${id}`, { activityId: onAccount, dealName: 'Umbrella pilot' })
    expect(linked.status).toBe(200)
    expect(linked.json.data).toMatchObject({ activityId: onAccount, dealName: 'Umbrella pilot', scheduledStart: '2027-03-03T15:00:00.000Z', meetingMinutes: 60 })
    const other = await activityOn('Umbrella another', {})
    expect((await call(ids.rep, 'PATCH', `/${id}`, { activityId: other })).json.error).toBe('errors.demos.demo_has_activity')
  })
})

describe('a CRM record snapshot for a demo planned from a meeting', () => {
  it('reads the stage from activities the caller may read, newest first, and nothing else', async () => {
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: ids.team, name: 'Snapshot check', sortOrder: 40 }).returning()
    const row = (userId: string, status: 'draft' | 'submitted', salesStage: string, updatedAt: string) => ({
      userId, teamId: ids.team, activityTypeId: type!.id, title: 'Initech', status, salesStage,
      forecastCategory: 'Commit', oppAmount: '120000', crmOppCloseDate: '2027-03-31', crmOppOwnerName: 'Dana Whitfield',
      crmWhatType: 'Opportunity' as const, crmWhatId: 'OPP-SNAP', crmWhatName: 'Initech renewal', crmAccountName: 'Initech',
      startDatetime: new Date('2027-01-20T15:00:00.000Z'), endDatetime: new Date('2027-01-20T16:00:00.000Z'), effortHours: '1',
      updatedAt: new Date(updatedAt),
    })
    await testDb.insert(schema.activities).values([
      row(ids.peer, 'submitted', 'Proposal', '2026-11-01T00:00:00.000Z'),
      row(ids.peer, 'draft', 'Peer draft', '2026-11-20T00:00:00.000Z'),
    ])
    const rep = await call<DemoCrmSnapshot | null>(ids.rep, 'GET', '/crm-snapshot?type=Opportunity&id=OPP-SNAP')
    expect(rep.status).toBe(200)
    // A teammate's draft is not the caller's to read.
    expect(rep.json.data).toEqual({
      accountName: 'Initech', salesStage: 'Proposal', forecastCategory: 'Commit', amount: 120000, closeDate: '2027-03-31', ownerName: 'Dana Whitfield',
    })
    expect((await call<DemoCrmSnapshot | null>(ids.peer, 'GET', '/crm-snapshot?type=Opportunity&id=OPP-SNAP')).json.data?.salesStage).toBe('Peer draft')
    expect((await call(ids.rep, 'GET', '/crm-snapshot?type=Opportunity&id=OPP-NONE')).json.data).toBeNull()
    expect((await call(ids.rep, 'GET', '/crm-snapshot?type=Contact&id=OPP-SNAP')).json.data).toBeNull()
    expect((await call(ids.rep, 'GET', '/crm-snapshot?type=Campaign&id=OPP-SNAP')).status).toBe(400)
  })
})

describe('notes from My Notes attached to a demo', () => {
  const note = { shared: '', secret: '', onPrivateMeeting: '', peers: '' }
  let demoId = ''

  beforeAll(async () => {
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: ids.team, name: 'Discovery', sortOrder: 2 }).returning()
    const activity = async (userId: string, title: string, isPrivateMeeting = false) => {
      const [row] = await testDb.insert(schema.activities).values({
        userId, teamId: ids.team, activityTypeId: type!.id, title, status: 'submitted', isPrivateMeeting,
        startDatetime: new Date('2027-01-20T15:00:00.000Z'), endDatetime: new Date('2027-01-20T16:00:00.000Z'), effortHours: '1',
      }).returning()
      return row!.id
    }
    const write = async (activityId: string, createdBy: string, body: string, isPrivate = false) => {
      const [row] = await testDb.insert(schema.activityNotes).values({ activityId, createdBy, body, isPrivate }).returning()
      return row!.id
    }
    const open = await activity(ids.rep, 'Initech discovery')
    note.shared = await write(open, ids.rep, '**Restore** takes them two days today. ' + 'x'.repeat(400))
    note.secret = await write(open, ids.rep, 'Champion is leaving in March.', true)
    note.onPrivateMeeting = await write(await activity(ids.rep, 'Confidential board prep', true), ids.rep, 'Budget is approved.')
    note.peers = await write(await activity(ids.peer, 'Peer call'), ids.peer, 'Not the rep\'s note.')
  })

  it('lists only the caller\'s own notes, shortened, and never a private meeting\'s name', async () => {
    const res = await call<DemoNoteRef[]>(ids.rep, 'GET', '/notes')
    expect(res.status).toBe(200)
    expect(res.json.data.map((n) => n.id).sort()).toEqual([note.shared, note.secret, note.onPrivateMeeting].sort())
    const shared = res.json.data.find((n) => n.id === note.shared)!
    expect([shared.activityTitle, shared.body.length, shared.isPrivate]).toEqual(['Initech discovery', 240, false])
    expect(res.json.data.find((n) => n.id === note.onPrivateMeeting)).toMatchObject({ activityTitle: null, activityIsPrivateMeeting: true })
  })

  it('attaches the owner\'s notes in order and refuses someone else\'s', async () => {
    const body = { teamId: ids.team, title: 'Initech follow-up', noDeal: true, productIds: [ids.shield] }
    expect((await call(ids.rep, 'POST', '/', { ...body, noteIds: [note.shared, note.peers] })).json.error).toBe('errors.demos.note_not_available')
    const res = await call<DemoSummary>(ids.rep, 'POST', '/', { ...body, noteIds: [note.secret, note.shared, note.secret] })
    expect(res.status).toBe(201)
    demoId = res.json.data.id
    const sheet = await call<DemoDetail>(ids.rep, 'GET', `/${demoId}`)
    expect(sheet.json.data.attachedNotes.map((n) => n.id)).toEqual([note.secret, note.shared])
    expect(sheet.json.data.attachedNotes[1]!.body.length).toBeGreaterThan(400)
  })

  it('keeps a private note from the owner\'s leader but shows it to an App Admin', async () => {
    expect((await call<DemoDetail>(ids.leader, 'GET', `/${demoId}`)).json.data.attachedNotes.map((n) => n.id)).toEqual([note.shared])
    expect((await call<DemoDetail>(ids.admin, 'GET', `/${demoId}`)).json.data.attachedNotes.map((n) => n.id)).toEqual([note.secret, note.shared])
  })

  it('replaces the attached notes on a change and drops a note deleted from My Notes', async () => {
    expect((await call(ids.rep, 'PATCH', `/${demoId}`, { noteIds: [note.peers] })).json.error).toBe('errors.demos.note_not_available')
    // A change that does not mention notes leaves them alone.
    await call(ids.rep, 'PATCH', `/${demoId}`, { title: 'Initech second call' })
    expect((await call<DemoDetail>(ids.rep, 'GET', `/${demoId}`)).json.data.attachedNotes).toHaveLength(2)
    await call(ids.rep, 'PATCH', `/${demoId}`, { noteIds: [note.onPrivateMeeting, note.shared] })
    await testDb.delete(schema.activityNotes).where(eq(schema.activityNotes.id, note.shared))
    const left = (await call<DemoDetail>(ids.rep, 'GET', `/${demoId}`)).json.data.attachedNotes
    expect(left).toEqual([expect.objectContaining({ id: note.onPrivateMeeting, activityTitle: null, body: 'Budget is approved.' })])
  })
})

describe('demo templates', () => {
  // Leaders hold the Playbooks page by default since v1.535.0, and that key covers system
  // templates. These tests start from an install where an App Admin took it away again.
  beforeAll(async () => {
    const { eq } = await import('drizzle-orm')
    await testDb.delete(schema.rolePermissions).where(eq(schema.rolePermissions.pageKey, 'playbooks'))
  })

  type T = import('../../shared/demoTemplate.js').DemoTemplate
  beforeAll(async () => {
    // The pain seeded above is deleted by an earlier test.
    const [pain] = await testDb.insert(schema.demoPains).values({ label: 'Audit takes weeks' }).returning()
    ids.pain = pain!.id
  })
  const choices = () => ({
    productIds: [ids.shield, ids.vault], meetingMinutes: 45, painId: ids.pain, roles: ['CISO', ' ciso ', 'Analyst'],
    expectedOutcomes: ['proposal', 'other'], expectedOutcomeOther: 'A pilot', notes: 'Lead with restore.',
  })

  it('keeps the form\'s choices as a personal template only its owner sees', async () => {
    const made = await call<T>(ids.rep, 'POST', '/templates', { scope: 'personal', name: ' Security first look ', ...choices() })
    expect(made.status).toBe(201)
    expect(made.json.data).toMatchObject({
      scope: 'personal', teamId: null, name: 'Security first look', meetingMinutes: 45, painId: ids.pain,
      roles: ['CISO', 'Analyst'], expectedOutcomes: ['proposal', 'other'], expectedOutcomeOther: 'A pilot', notes: 'Lead with restore.', canManage: true,
    })
    expect(made.json.data.products.map((p) => p.id)).toEqual([ids.shield, ids.vault])
    const mine = await call<T[]>(ids.rep, 'GET', `/templates?teamId=${ids.team}`)
    expect(mine.json.data.map((t) => t.name)).toContain('Security first look')
    expect(mine.json.meta['scopes']).toEqual(['personal'])
    const peer = await call<T[]>(ids.peer, 'GET', `/templates?teamId=${ids.team}`)
    expect(peer.json.data.map((t) => t.name)).not.toContain('Security first look')
    // Someone else's personal template answers as not found, for the leader and the App Admin too.
    for (const who of [ids.peer, ids.leader, ids.admin]) {
      expect((await call(who, 'PATCH', `/templates/${made.json.data.id}`, { name: 'Mine now' })).status).toBe(404)
      expect((await call(who, 'DELETE', `/templates/${made.json.data.id}`)).status).toBe(404)
    }
  })

  it('lets a team\'s leader keep a team template the whole team reads', async () => {
    expect((await call(ids.rep, 'POST', '/templates', { scope: 'team', teamId: ids.team, name: 'Nope' })).status).toBe(403)
    expect((await call(ids.leader, 'POST', '/templates', { scope: 'team', name: 'No team' })).status).toBe(400)
    expect((await call(ids.leader, 'POST', '/templates', { scope: 'team', teamId: ids.otherTeam, name: 'Not my team' })).status).toBe(403)
    const made = await call<T>(ids.leader, 'POST', '/templates', { scope: 'team', teamId: ids.team, name: 'Team standard', productIds: [ids.vault], meetingMinutes: 30 })
    expect(made.status).toBe(201)
    expect(made.json.data).toMatchObject({ scope: 'team', teamId: ids.team, teamName: 'Field Team', canManage: true })
    const rep = await call<T[]>(ids.rep, 'GET', `/templates?teamId=${ids.team}`)
    expect(rep.json.data.find((t) => t.id === made.json.data.id)).toMatchObject({ name: 'Team standard', canManage: false })
    expect((await call(ids.leader, 'GET', `/templates?teamId=${ids.team}`)).json.meta['scopes']).toEqual(['personal', 'team'])
    // Another team does not see it, and its leader cannot change it.
    expect((await call<T[]>(ids.otherLeader, 'GET', '/templates')).json.data.map((t) => t.id)).not.toContain(made.json.data.id)
    expect((await call(ids.otherLeader, 'PATCH', `/templates/${made.json.data.id}`, { name: 'Theirs' })).status).toBe(404)
    expect((await call(ids.rep, 'PATCH', `/templates/${made.json.data.id}`, { name: 'Mine' })).status).toBe(403)
    expect((await call(ids.rep, 'DELETE', `/templates/${made.json.data.id}`)).status).toBe(403)
    expect((await call(ids.rep, 'GET', `/templates?teamId=${ids.otherTeam}`)).status).toBe(403)
  })

  it('keeps system templates for App Admins to manage and everyone to read', async () => {
    expect((await call(ids.leader, 'POST', '/templates', { scope: 'system', name: 'Nope' })).status).toBe(403)
    const made = await call<T>(ids.admin, 'POST', '/templates', { scope: 'system', name: 'Company first call', productIds: [ids.vault, ids.foreign] })
    expect(made.status).toBe(201)
    expect(made.json.data).toMatchObject({ scope: 'system', teamId: null, canManage: true })
    expect((await call(ids.admin, 'GET', `/templates?teamId=${ids.team}`)).json.meta['scopes']).toEqual(['personal', 'team', 'system'])
    const seen = (await call<T[]>(ids.otherLeader, 'GET', '/templates')).json.data.find((t) => t.id === made.json.data.id)
    expect(seen).toMatchObject({ name: 'Company first call', canManage: false })
    expect((await call(ids.leader, 'DELETE', `/templates/${made.json.data.id}`)).status).toBe(403)
    // Listed personal first, then team, then system.
    const order = (await call<T[]>(ids.leader, 'GET', `/templates?teamId=${ids.team}`)).json.data.map((t) => t.scope)
    expect(order).toEqual([...order].sort((a, b) => ['personal', 'team', 'system'].indexOf(a) - ['personal', 'team', 'system'].indexOf(b)))
  })

  it('lets someone with the Playbooks page key manage system templates', async () => {
    const { eq } = await import('drizzle-orm')
    await testDb.insert(schema.rolePermissions).values({ role: 'leader', pageKey: 'playbooks', hasAccess: true })
    try {
      const made = await call<T>(ids.leader, 'POST', '/templates', { scope: 'system', name: 'Playbook owner template' })
      expect(made.status).toBe(201)
      expect(made.json.data).toMatchObject({ scope: 'system', canManage: true })
      expect((await call(ids.leader, 'GET', `/templates?teamId=${ids.team}`)).json.meta['scopes']).toEqual(['personal', 'team', 'system'])
      // A contributor on the same team holds no such grant.
      expect((await call(ids.rep, 'DELETE', `/templates/${made.json.data.id}`)).status).toBe(403)
      expect((await call(ids.leader, 'DELETE', `/templates/${made.json.data.id}`)).status).toBe(200)
    } finally {
      await testDb.delete(schema.rolePermissions).where(eq(schema.rolePermissions.pageKey, 'playbooks'))
    }
    expect((await call(ids.leader, 'POST', '/templates', { scope: 'system', name: 'Nope again' })).status).toBe(403)
  })

  it('changes and deletes a template, and refuses unknown products and pains', async () => {
    const made = await call<T>(ids.rep, 'POST', '/templates', { scope: 'personal', name: 'To change', ...choices() })
    const id = made.json.data.id
    expect((await call(ids.rep, 'PATCH', `/templates/${id}`, { productIds: [crypto.randomUUID()] })).json.error).toBe('errors.demos.product_not_available')
    expect((await call(ids.rep, 'PATCH', `/templates/${id}`, { painId: crypto.randomUUID() })).json.error).toBe('errors.demos.pain_not_found')
    expect((await call(ids.rep, 'POST', '/templates', { scope: 'personal', name: '' })).status).toBe(400)
    const changed = await call<T>(ids.rep, 'PATCH', `/templates/${id}`, { name: 'Changed', productIds: [ids.vault], expectedOutcomes: ['proposal'], meetingMinutes: null, painId: null })
    expect(changed.json.data).toMatchObject({ name: 'Changed', expectedOutcomes: ['proposal'], expectedOutcomeOther: '', meetingMinutes: null, painId: null })
    expect(changed.json.data.products.map((p) => p.id)).toEqual([ids.vault])
    // Renaming alone keeps the choices.
    const renamed = await call<T>(ids.rep, 'PATCH', `/templates/${id}`, { name: 'Renamed' })
    expect(renamed.json.data.products.map((p) => p.id)).toEqual([ids.vault])
    expect((await call(ids.rep, 'DELETE', `/templates/${id}`)).status).toBe(200)
    expect((await call(ids.rep, 'DELETE', `/templates/${id}`)).status).toBe(404)
  })

  it('remembers the template a demo was planned from, by name', async () => {
    type D = import('../../shared/demoRecord.js').DemoSummary
    const tpl = await call<T>(ids.rep, 'POST', '/templates', { scope: 'personal', name: 'Remembered', ...choices() })
    const plain = await call<D>(ids.rep, 'POST', '/', { teamId: ids.team, title: 'No template', noDeal: true, productIds: [ids.shield] })
    expect(plain.json.data.templateName).toBeNull()
    const made = await call<D>(ids.rep, 'POST', '/', { teamId: ids.team, title: 'From a template', noDeal: true, productIds: [ids.shield], templateId: tpl.json.data.id })
    expect(made.status).toBe(201)
    expect(made.json.data.templateName).toBe('Remembered')
    // Someone else's personal template, or an unknown one, is refused.
    for (const who of [ids.peer, ids.leader]) {
      expect((await call(who, 'POST', '/', { teamId: ids.team, title: 'Theirs', noDeal: true, productIds: [ids.shield], templateId: tpl.json.data.id })).json.error).toBe('errors.demos.template_not_available')
    }
    expect((await call(ids.rep, 'PATCH', `/${plain.json.data.id}`, { templateId: crypto.randomUUID() })).json.error).toBe('errors.demos.template_not_available')
    // A change that does not name a template keeps it; naming one sets it; null clears it.
    expect((await call<D>(ids.rep, 'PATCH', `/${made.json.data.id}`, { title: 'Renamed demo' })).json.data.templateName).toBe('Remembered')
    expect((await call<D>(ids.rep, 'PATCH', `/${plain.json.data.id}`, { templateId: tpl.json.data.id })).json.data.templateName).toBe('Remembered')
    expect((await call<D>(ids.rep, 'PATCH', `/${plain.json.data.id}`, { templateId: null })).json.data.templateName).toBeNull()
    // A teammate reading the demo sees the name; a rename shows; a deleted template keeps the last name it had.
    expect((await call<D>(ids.peer, 'GET', `/${made.json.data.id}`)).json.data.templateName).toBe('Remembered')
    await call(ids.rep, 'PATCH', `/templates/${tpl.json.data.id}`, { name: 'Renamed template' })
    expect((await call<D>(ids.rep, 'GET', `/${made.json.data.id}`)).json.data.templateName).toBe('Renamed template')
    await call(ids.rep, 'DELETE', `/templates/${tpl.json.data.id}`)
    expect((await call<D>(ids.rep, 'GET', `/${made.json.data.id}`)).json.data.templateName).toBe('Renamed template')
  })

  it('is refused while Demos is off', async () => {
    await setDemos(false)
    expect((await call(ids.rep, 'GET', '/templates')).json.error).toBe('errors.demos.disabled')
    expect((await call(ids.rep, 'POST', '/templates', { scope: 'personal', name: 'Off' })).json.error).toBe('errors.demos.disabled')
    await setDemos(true)
  })
})

describe('reviewing a demo and its history', () => {
  const demo = { first: '', second: '', other: '', unlinked: '' }
  const activityFor = async (userId: string, teamId: string, title: string, crm: Record<string, unknown>, status: 'draft' | 'submitted' = 'submitted') => {
    const [type] = await testDb.select().from(schema.teamActivityTypes).where(and(eq(schema.teamActivityTypes.teamId, teamId), eq(schema.teamActivityTypes.name, 'Demo'))).limit(1)
    const typeId = type?.id ?? (await testDb.insert(schema.teamActivityTypes).values({ teamId, name: 'Demo', sortOrder: 1 }).returning())[0]!.id
    const [a] = await testDb.insert(schema.activities).values({
      userId, teamId, activityTypeId: typeId, title, status, effortHours: '1.50',
      startDatetime: new Date('2027-03-01T15:00:00.000Z'), endDatetime: new Date('2027-03-01T16:00:00.000Z'), ...crm,
    }).returning()
    return a!.id
  }
  const opp = { crmWhatId: 'OPP-1', crmWhatType: 'Opportunity' as const, crmWhatName: 'Hooli expansion', crmAccountId: 'ACC-1', crmAccountName: 'Hooli' }

  beforeAll(async () => {
    const plan = async (as: string, teamId: string, title: string, productId: string, activityId: string | null) =>
      (await call<DemoSummary>(as, 'POST', '/', { teamId, title, noDeal: true, productIds: [productId], activityId })).json.data.id
    demo.first = await plan(ids.rep, ids.team, 'Hooli first look', ids.shield, await activityFor(ids.rep, ids.team, 'Hooli first look', { ...opp, crmRelatedName: 'Hooli POV', crmEvalStatus: 'On track' }))
    demo.second = await plan(ids.peer, ids.team, 'Hooli deep dive', ids.shield, await activityFor(ids.peer, ids.team, 'Hooli deep dive', opp))
    // Same Account, a different Opportunity, in a team the rep is not on.
    demo.other = await plan(ids.otherLeader, ids.otherTeam, 'Hooli other team', ids.foreign,
      await activityFor(ids.otherLeader, ids.otherTeam, 'Hooli other', { crmWhatId: 'OPP-2', crmWhatType: 'Opportunity', crmWhatName: 'Hooli renewal', crmAccountId: 'ACC-1', crmAccountName: 'Hooli' }))
    demo.unlinked = await plan(ids.rep, ids.team, 'No activity', ids.shield, null)
  })

  it('sends the linked activity\'s hours, CRM names and Project', async () => {
    const d = (await call<DemoDetail>(ids.rep, 'GET', `/${demo.first}`)).json.data
    expect(d.effortHours).toBe(1.5)
    expect(d.crm).toEqual({
      whatType: 'Opportunity', whatName: 'Hooli expansion', accountName: 'Hooli', repName: null,
      salesStage: null, forecastCategory: null, amount: null, closeDate: null, source: 'activity',
    })
    expect(d.project).toMatchObject({ name: 'Hooli POV', status: 'On track' })
    expect(d.activity).toMatchObject({ title: 'Hooli first look', effortHours: 1.5, status: 'submitted' })
    const none = (await call<DemoDetail>(ids.rep, 'GET', `/${demo.unlinked}`)).json.data
    expect([none.effortHours, none.crm, none.activity, none.project]).toEqual([null, null, null, null])
  })

  it('sends the Opportunity\'s ACV as pipeline, with one key per Opportunity and never its id', async () => {
    await testDb.update(schema.activities).set({ acv: '180000.00' }).where(eq(schema.activities.crmWhatId, 'OPP-1'))
    const first = (await call<DemoDetail>(ids.rep, 'GET', `/${demo.first}`)).json.data
    const second = (await call<DemoDetail>(ids.rep, 'GET', `/${demo.second}`)).json.data
    expect(first.pipeline).toMatchObject({ acv: 180000 })
    expect(second.pipeline).toEqual(first.pipeline)
    expect(JSON.stringify(first.pipeline)).not.toContain('OPP-1')
    // No ACV, no activity, or an Account instead of an Opportunity: nothing.
    expect((await call<DemoDetail>(ids.rep, 'GET', `/${demo.unlinked}`)).json.data.pipeline).toBeNull()
    await testDb.update(schema.activities).set({ acv: null }).where(eq(schema.activities.crmWhatId, 'OPP-1'))
    expect((await call<DemoDetail>(ids.rep, 'GET', `/${demo.first}`)).json.data.pipeline).toBeNull()
  })

  it('keeps a teammate\'s draft activity out of the demo', async () => {
    const id = (await call<DemoSummary>(ids.peer, 'POST', '/', {
      teamId: ids.team, title: 'Draft one', noDeal: true, productIds: [ids.shield], activityId: await activityFor(ids.peer, ids.team, 'Draft one', opp, 'draft'),
    })).json.data.id
    const asRep = (await call<DemoDetail>(ids.rep, 'GET', `/${id}`)).json.data
    expect([asRep.effortHours, asRep.crm, asRep.activity]).toEqual([null, null, null])
    expect((await call<DemoDetail>(ids.peer, 'GET', `/${id}`)).json.data.activity?.status).toBe('draft')
    // The draft is the peer's, so the rep's History leaves it out and the peer's own includes it.
    type H = import('../../shared/demoRecord.js').DemoHistory
    const titles = async (as: string) => (await call<H>(as, 'GET', `/${demo.first}/history`)).json.data.groups[0]!.activities.map((a) => a.title).sort()
    expect(await titles(ids.rep)).toEqual(['Hooli deep dive', 'Hooli first look'])
    expect(await titles(ids.peer)).toEqual(['Draft one', 'Hooli deep dive', 'Hooli first look'])
    await call(ids.peer, 'DELETE', `/${id}`)
  })

  it('lists the activities on the same Opportunity and Account the caller can read, grouped by Opportunity', async () => {
    type H = import('../../shared/demoRecord.js').DemoHistory
    // A private meeting straight on the Account, and a non-demo activity on the Opportunity.
    await activityFor(ids.peer, ids.team, 'Secret sync', { crmWhatId: 'ACC-1', crmWhatType: 'Account', crmWhatName: 'Hooli', isPrivateMeeting: true })
    await activityFor(ids.peer, ids.team, 'Hooli discovery', { ...opp, salesStage: 'Proposal' })
    const rep = (await call<H>(ids.rep, 'GET', `/${demo.first}/history`)).json.data
    expect([rep.opportunity, rep.account]).toEqual([{ name: 'Hooli expansion' }, { name: 'Hooli' }])
    // The other team's Opportunity is on the same Account, but the rep cannot see that team.
    expect(rep.groups.map((g) => [g.kind, g.name, g.isCurrent, g.activities.length])).toEqual([['opportunity', 'Hooli expansion', true, 3], ['account', 'Hooli', false, 1]])
    const current = rep.groups[0]!
    expect([current.hours, current.stage]).toEqual([4.5, 'Proposal'])
    const first = current.activities.find((a) => a.title === 'Hooli first look')!
    expect([first.isCurrent, first.isOwner, first.demoId, first.typeName, first.effortHours]).toEqual([true, true, demo.first, 'Demo', 1.5])
    const second = current.activities.find((a) => a.title === 'Hooli deep dive')!
    expect([second.isCurrent, second.isOwner, second.demoId]).toEqual([false, false, demo.second])
    expect(current.activities.find((a) => a.title === 'Hooli discovery')!.demoId).toBeNull()
    // A private meeting keeps its name to itself.
    expect(rep.groups[1]!.activities[0]).toMatchObject({ title: null, ownerName: expect.any(String) })
    const admin = (await call<H>(ids.admin, 'GET', `/${demo.first}/history`)).json.data
    expect(admin.groups.map((g) => g.name)).toEqual(['Hooli expansion', 'Hooli renewal', 'Hooli'])
    expect(admin.groups[1]!.activities[0]!.demoId).toBe(demo.other)
    expect((await call<H>(ids.rep, 'GET', `/${demo.unlinked}/history`)).json.data).toEqual({ opportunity: null, account: null, groups: [] })
    expect((await call(ids.otherLeader, 'GET', `/${demo.first}/history`)).status).toBe(404)
  })

  it('lets only the owner record the review and follow-ups', async () => {
    expect((await call(ids.peer, 'PATCH', `/${demo.first}/review`, { disposition: 'no_show' })).status).toBe(403)
    expect((await call(ids.leader, 'PATCH', `/${demo.first}/review`, { disposition: 'no_show' })).status).toBe(403)
    expect((await call(ids.otherLeader, 'PATCH', `/${demo.first}/review`, { disposition: 'no_show' })).status).toBe(404)
    expect((await call(ids.rep, 'PATCH', `/${demo.first}/review`, { disposition: 'great' })).status).toBe(400)
    const base = async (kind: 'assessment' | 'sentiment' | 'next_step' | 'follow_up', key: string) => (await testDb.select().from(schema.demoReviewChoices)
      .where(and(eq(schema.demoReviewChoices.kind, kind), eq(schema.demoReviewChoices.key, key))))[0]!
    const strong = await base('assessment', 'strong_fit')
    const champion = await base('sentiment', 'champion_engaged')
    const recording = await base('follow_up', 'send_recording')
    // The Review tab is offered the approved items, and only the owner asks for them.
    const choices = await call<{ id: string; kind: string }[]>(ids.rep, 'GET', `/${demo.first}/review/choices`)
    expect(choices.json.data.map((c) => c.id)).toEqual(expect.arrayContaining([strong.id, champion.id, recording.id]))
    expect((await call(ids.peer, 'GET', `/${demo.first}/review/choices`)).status).toBe(403)
    // Completed needs its Assessment and Sentiment; a pick of the wrong kind is refused.
    const missing = await call(ids.rep, 'PATCH', `/${demo.first}/review`, { disposition: 'completed', assessment: { choiceId: strong.id } })
    expect([missing.status, missing.json.error]).toEqual([400, 'errors.demos.review_needs_assessment'])
    expect((await call(ids.rep, 'PATCH', `/${demo.first}/review`, { disposition: 'completed', assessment: { choiceId: champion.id }, sentiment: { choiceId: champion.id } })).status).toBe(400)
    const res = await call<DemoSummary>(ids.rep, 'PATCH', `/${demo.first}/review`, {
      disposition: 'completed', assessment: { choiceId: strong.id }, sentiment: { choiceId: champion.id }, nextStep: { writeIn: ' Proposal walkthrough ' },
      outcomeSummary: ' They asked for pricing. ',
      followUps: [
        { id: 'a', text: ' Send the recording ', done: false, due: '2027-03-05', choiceId: recording.id },
        { id: 'b', text: '   ', done: false, due: null }, { id: 'c', text: 'Book review', done: true, due: 'soon' },
      ],
    })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({
      status: 'completed', disposition: 'completed', outcomeSummary: 'They asked for pricing.',
      assessment: { choiceId: strong.id, key: 'strong_fit', label: null, category: 'fit', icon: 'CircleCheckBig' },
      sentiment: { choiceId: champion.id, key: 'champion_engaged', category: 'positive' },
      nextStep: { key: null, label: 'Proposal walkthrough', category: null },
      followUps: [
        { id: 'a', text: 'Send the recording', done: false, due: '2027-03-05', choiceId: recording.id, icon: 'Send' },
        { id: 'c', text: 'Book review', done: true, due: null, choiceId: null, icon: null },
      ],
    })
    // The next step written in is now a User Created Next Steps item of the owner's, for every product.
    const written = (await testDb.select().from(schema.demoReviewChoices).where(eq(schema.demoReviewChoices.label, 'Proposal walkthrough')))[0]!
    expect(written).toMatchObject({ kind: 'next_step', allProducts: true, createdBy: ids.rep, approvedAt: null })
    expect(res.json.data.nextStep!.choiceId).toBe(written.id)
    const reviewedAt = res.json.data.reviewedAt
    expect(reviewedAt).not.toBeNull()
    // Ticking a follow-up sends only the follow-ups and keeps the rest.
    const ticked = await call<DemoSummary>(ids.rep, 'PATCH', `/${demo.first}/review`, { followUps: [{ id: 'a', text: 'Send the recording', done: true, due: '2027-03-05', choiceId: recording.id }] })
    expect(ticked.json.data).toMatchObject({ status: 'completed', disposition: 'completed', assessment: { choiceId: strong.id }, nextStep: { label: 'Proposal walkthrough' }, reviewedAt })
    expect(ticked.json.data.followUps).toHaveLength(1)
    // A deleted item still reads on the demo.
    await testDb.delete(schema.demoReviewChoices).where(eq(schema.demoReviewChoices.id, written.id))
    const kept = await call<DemoSummary>(ids.rep, 'PATCH', `/${demo.first}/review`, { outcomeSummary: 'Still there' })
    expect(kept.json.data.nextStep).toMatchObject({ choiceId: written.id, label: 'Proposal walkthrough' })
    // No-Show keeps no Assessment or Sentiment, and refuses one.
    expect((await call(ids.rep, 'PATCH', `/${demo.first}/review`, { disposition: 'no_show', assessment: { choiceId: strong.id } })).status).toBe(400)
    const noShow = await call<DemoSummary>(ids.rep, 'PATCH', `/${demo.first}/review`, { disposition: 'no_show' })
    expect(noShow.json.data).toMatchObject({ disposition: 'no_show', assessment: null, sentiment: null, nextStep: { label: 'Proposal walkthrough' } })
    // A reviewed demo's plan is closed; clearing the disposition reopens it and drops every pick.
    expect((await call(ids.rep, 'PATCH', `/${demo.first}`, { title: 'Changed' })).status).toBe(409)
    const cleared = await call<DemoSummary>(ids.rep, 'PATCH', `/${demo.first}/review`, { disposition: null })
    expect(cleared.json.data).toMatchObject({ status: 'planned', disposition: null, nextStep: null, reviewedAt: null })
  })
})

describe('content kept for All products (v1.541.0)', () => {
  it('goes with every product in the library and only its choice questions into Quick discovery', async () => {
    const added = await testDb.insert(schema.demoDiscoveryQuestions).values([
      { productId: null, position: 0, kind: 'open', groupLabel: 'Value / Impact', question: 'Who benefits first?', options: [] },
      { productId: null, position: 1, kind: 'choice', question: 'Who owns this today?', options: [{ label: 'IT', impactType: 'ok', impactText: '' }, { label: 'Nobody', impactType: 'warn', impactText: '' }] },
      { productId: null, position: 2, kind: 'open', question: 'Waiting for approval', options: [], approvedAt: null },
    ]).returning()
    const [objection] = await testDb.insert(schema.demoObjections).values({ productId: null, position: 0, question: 'No time this quarter', answer: 'Start with one team.' }).returning()
    try {
      const library = await call<DemoLibraryProduct[]>(ids.rep, 'GET', `/library?teamId=${ids.team}`)
      for (const p of library.json.data) {
        // The product's own questions first, then the All products ones; nothing unapproved.
        expect(p.discovery.slice(-2).map((q) => [q.question, q.productId, q.kind])).toEqual([['Who benefits first?', null, 'open'], ['Who owns this today?', null, 'choice']])
        expect(p.objections.at(-1)?.question).toBe('No time this quarter')
      }
      const options = await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)
      const general = options.json.data.discovery.filter((q) => q.productId === null)
      expect(general.map((q) => q.question)).toEqual(['Who owns this today?'])
      expect(options.json.data.discovery.every((q) => q.kind === 'choice')).toBe(true)
    } finally {
      for (const row of added) await testDb.delete(schema.demoDiscoveryQuestions).where(eq(schema.demoDiscoveryQuestions.id, row.id))
      await testDb.delete(schema.demoObjections).where(eq(schema.demoObjections.id, objection!.id))
    }
  })
})

describe('use cases behind a plan\'s steps (v1.567.0)', () => {
  it('sends the approved use cases the steps point at, with the options and with the demo', async () => {
    const [shown] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 0, title: 'Restore in minutes', goal: 'Nobody waits a day for a file', successSignal: 'The restore ticket queue is empty' }).returning()
    const [waiting] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 1, title: 'Waiting for approval', approvedAt: null }).returning()
    const [unused] = await testDb.insert(schema.demoUseCases).values({ productId: ids.shield, position: 0, title: 'No step shows this' }).returning()
    const vaultSteps = await testDb.select().from(schema.demoSteps).where(eq(schema.demoSteps.productId, ids.vault))
    const restore = vaultSteps.find((s) => s.title === 'Vault restore')!
    const reports = vaultSteps.find((s) => s.title === 'Vault reports')!
    await testDb.update(schema.demoSteps).set({ useCaseId: shown!.id }).where(eq(schema.demoSteps.id, restore.id))
    await testDb.update(schema.demoSteps).set({ useCaseId: waiting!.id }).where(eq(schema.demoSteps.id, reports.id))
    // An earlier test retired the product; this one plans with it.
    await testDb.update(schema.products).set({ demoStatus: 'published' }).where(eq(schema.products.id, ids.vault))
    try {
      const options = await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)
      // Approved ones only, whether or not a step shows them yet; each step says which it shows.
      expect(options.json.data.useCases.map((u) => u.title).sort()).toEqual(['No step shows this', 'Restore in minutes'])
      // v1.570.0: the same approved use cases for the script builder, with what they serve and their script.
      const offered = options.json.data.scriptUseCases.find((u) => u.id === shown!.id)!
      expect(options.json.data.scriptUseCases.map((u) => u.title).sort()).toEqual(['No step shows this', 'Restore in minutes'])
      expect(offered).toMatchObject({ goal: 'Nobody waits a day for a file', outcomeKeys: [], outcomes: [], painIds: [], values: [], stories: [], questions: [] })
      const vault = options.json.data.products.find((p) => p.id === ids.vault)!
      expect(vault.steps.find((st) => st.id === restore.id)?.useCaseId).toBe(shown!.id)

      const created = await call<DemoSummary>(ids.rep, 'POST', '', { teamId: ids.team, title: 'Use case demo', noDeal: true, productIds: [ids.vault, ids.shield], meetingMinutes: null })
      expect(created.status).toBe(201)
      const detail = await call<DemoDetail>(ids.rep, 'GET', `/${created.json.data.id}`)
      // Only what a step of this plan points at: not the one waiting for approval, not the one with no step.
      expect(detail.json.data.useCases).toEqual([{ id: shown!.id, productId: ids.vault, title: 'Restore in minutes', goal: 'Nobody waits a day for a file', successSignal: 'The restore ticket queue is empty' }])
      // The plan itself is unchanged: same steps, same order.
      expect(detail.json.data.plan.steps.map((st) => st.title)).toEqual(['Vault welcome', 'Vault restore', 'Vault reports', 'Shield policies', 'Vault close'])
      expect(detail.json.data.plan.scripted).toBe(false)

      // v1.571.0: with a script picked, the demo's plan is the script's use cases between the opening and closing.
      const scripted = await call<DemoSummary>(ids.rep, 'PATCH', `/${created.json.data.id}`, { script: [{ useCaseId: unused!.id, skipStepIds: [] }, { useCaseId: shown!.id, skipStepIds: [] }] })
      expect(scripted.status).toBe(200)
      const followed = await call<DemoDetail>(ids.rep, 'GET', `/${created.json.data.id}`)
      expect(followed.json.data.plan.scripted).toBe(true)
      expect(followed.json.data.plan.steps.map((st) => st.title)).toEqual(['Vault welcome', 'Vault restore', 'Vault close'])
      // The main steps of use cases the script does not pick are listed as left out, not dropped silently.
      expect(followed.json.data.plan.cut.filter((c) => c.reason === 'script').map((c) => c.step.title)).toEqual(['Vault reports', 'Shield policies'])
      expect(followed.json.data.useCases.map((u) => u.id)).toEqual([shown!.id])
      // v1.585.0: the opening step is the demo's own, so the use case it comes from is not listed unless the script picked it.
      const welcome = vaultSteps.find((st) => st.title === 'Vault welcome')!
      const [opener] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 2, title: 'Opens the demo' }).returning()
      await testDb.update(schema.demoSteps).set({ useCaseId: opener!.id }).where(eq(schema.demoSteps.id, welcome.id))
      // A use case kept for All products is offered whatever products are picked, and its steps come with the options.
      const [shared] = await testDb.insert(schema.demoUseCases).values({ productId: null, position: 0, title: 'Agree the goal' }).returning()
      const [sharedStep] = await testDb.insert(schema.demoSteps).values({ productId: null, useCaseId: shared!.id, position: 0, title: 'Confirm the goal', durationMinutes: 3 }).returning()
      try {
        const picked = await call<DemoDetail>(ids.rep, 'GET', `/${created.json.data.id}`)
        expect(picked.json.data.plan.steps.map((st) => st.title)).toEqual(['Vault welcome', 'Vault restore', 'Vault close'])
        expect(picked.json.data.useCases.map((u) => u.id)).toEqual([shown!.id])
        const withShared = await call<DemoPlanningOptions>(ids.rep, 'GET', `/options?teamId=${ids.team}`)
        expect(withShared.json.data.sharedSteps.map((st) => st.title)).toEqual(['Confirm the goal'])
        expect(withShared.json.data.scriptUseCases[0]).toMatchObject({ id: shared!.id, productId: null })
        // With no script it is told first, after the opening, and named ahead of the products' use cases.
        await call(ids.rep, 'PATCH', `/${created.json.data.id}`, { script: [] })
        const everything = await call<DemoDetail>(ids.rep, 'GET', `/${created.json.data.id}`)
        expect(everything.json.data.plan.steps.map((st) => st.title)).toEqual(['Vault welcome', 'Confirm the goal', 'Vault restore', 'Vault reports', 'Shield policies', 'Vault close'])
        expect(everything.json.data.useCases.map((u) => u.title)).toEqual(['Agree the goal', 'Restore in minutes', 'Opens the demo'])
      } finally {
        await testDb.delete(schema.demoSteps).where(eq(schema.demoSteps.id, sharedStep!.id))
        for (const u of [opener, shared]) await testDb.delete(schema.demoUseCases).where(eq(schema.demoUseCases.id, u!.id))
      }
      // A script whose use cases are all gone changes nothing. (A fixed id: changing the last digit of a real one
      // left it unchanged one time in 16 and made this test flaky.)
      await call(ids.rep, 'PATCH', `/${created.json.data.id}`, { script: [{ useCaseId: '00000000-0000-4000-8000-000000000000', skipStepIds: [] }] })
      const fallback = await call<DemoDetail>(ids.rep, 'GET', `/${created.json.data.id}`)
      expect(fallback.json.data.plan.scripted).toBe(false)
      expect(fallback.json.data.plan.steps.map((st) => st.title)).toEqual(['Vault welcome', 'Vault restore', 'Vault reports', 'Shield policies', 'Vault close'])
      await call(ids.rep, 'DELETE', `/${created.json.data.id}`)
    } finally {
      for (const u of [shown, waiting, unused]) await testDb.delete(schema.demoUseCases).where(eq(schema.demoUseCases.id, u!.id))
      await testDb.update(schema.products).set({ demoStatus: 'retired' }).where(eq(schema.products.id, ids.vault))
    }
  })
})
