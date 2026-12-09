// Adding discovery questions and pains from Plan a Demo (v1.536.0), against
// pglite: who may add and delete, what the form is offered, and what a demo keeps.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoDiscoveryQuestion, DemoPain } from '../../shared/demoContent.js'
import type { DemoPlanningOptions, DemoSummary } from '../../shared/demoRecord.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let teamId = ''
let productId = ''
let draftProductId = ''
const ids: Record<'teamAdmin' | 'leader' | 'rep' | 'otherRep' | 'outsider', string> = { teamAdmin: '', leader: '', rep: '', otherRep: '', outsider: '' }
type Who = keyof typeof ids

async function call<T>(who: Who, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-user': ids[who] },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

const question = (text: string, extra: Record<string, unknown> = {}) => ({
  teamId, productId, question: text, options: [{ label: 'Yes' }, { label: 'No', impactText: 'Skip the audit view' }], ...extra,
})
const options = async (who: Who) => (await call<DemoPlanningOptions>(who, 'GET', `/options?teamId=${teamId}`)).json.data

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  const [other] = await testDb.insert(schema.teams).values({ name: 'Channel', slug: 'channel' }).returning()
  teamId = team!.id
  const person = async (key: Who, name: string, role: 'contributor' | 'leader' | 'team_admin', team_ = teamId) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${key}@example.com`, displayName: name }).returning()
    ids[key] = u!.id
    await testDb.insert(schema.teamMembers).values({ teamId: team_, userId: u!.id, role })
  }
  await person('teamAdmin', 'Tara Admin', 'team_admin')
  await person('leader', 'Lee Leader', 'leader')
  await person('rep', 'Riley Rep', 'contributor')
  await person('otherRep', 'Other Rep', 'contributor')
  await person('outsider', 'Olive Outside', 'contributor', other!.id)
  const [product] = await testDb.insert(schema.products).values({ name: 'Acme Vault', demoStatus: 'published' }).returning()
  const [draft] = await testDb.insert(schema.products).values({ name: 'Acme Draft', demoStatus: 'draft' }).returning()
  productId = product!.id
  draftProductId = draft!.id
  await testDb.insert(schema.productTeams).values([{ productId, teamId }, { productId: draftProductId, teamId }])
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use(async (req, _res, next) => {
    const id = String(req.headers['x-test-user'])
    const [u] = await testDb.select().from(schema.users).where(eq(schema.users.id, id)).limit(1)
    ;(req as unknown as { user: unknown }).user = { id, email: u!.email, displayName: u!.displayName, isAppAdmin: false }
    next()
  })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('adding a discovery question from Plan a Demo', () => {
  it('saves a contributor\'s question unapproved, and a leader\'s approved', async () => {
    const rep = await call<DemoDiscoveryQuestion>('rep', 'POST', '/content/discovery-questions', question('Do auditors need access?'))
    expect(rep.status).toBe(201)
    expect(rep.json.data.approval).toMatchObject({ approved: false, mine: true, createdByName: 'Riley Rep', canDelete: true })
    expect(rep.json.data.options).toEqual([
      { label: 'Yes', impactType: 'info', impactText: '' },
      { label: 'No', impactType: 'info', impactText: 'Skip the audit view' },
    ])
    const leader = await call<DemoDiscoveryQuestion>('leader', 'POST', '/content/discovery-questions', question('How many regions?'))
    expect(leader.json.data.approval?.approved).toBe(true)
    expect(leader.json.data.position).toBe(1)
  })

  it('keeps the sign picked for each answer', async () => {
    const res = await call<DemoDiscoveryQuestion>('rep', 'POST', '/content/discovery-questions', question('How do you track access today?', {
      options: [
        { label: 'Spreadsheets', impactType: 'ok', impactText: 'Lead with the import step' },
        { label: 'Nothing', impactType: 'warn', impactText: '' },
      ],
    }))
    expect(res.status).toBe(201)
    expect(res.json.data.options.map((o) => o.impactType)).toEqual(['ok', 'warn'])
  })

  it('needs the text and two different answers', async () => {
    for (const body of [
      question(''),
      question('One answer', { options: [{ label: 'Yes' }] }),
      question('Same twice', { options: [{ label: 'Yes' }, { label: 'yes' }] }),
    ]) {
      const res = await call('rep', 'POST', '/content/discovery-questions', body)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('errors.demos.discovery_invalid')
    }
  })

  it('refuses another team and a product that is not published', async () => {
    expect((await call('outsider', 'POST', '/content/discovery-questions', question('From outside'))).status).toBe(403)
    const draft = await call('rep', 'POST', '/content/discovery-questions', question('For a draft', { productId: draftProductId }))
    expect(draft.status).toBe(400)
    expect(draft.json.error).toBe('errors.demos.product_not_available')
  })

  it('offers unapproved questions to everyone on the form, marked as such', async () => {
    const seen = (await options('otherRep')).discovery
    const waiting = seen.find((q) => q.question === 'Do auditors need access?')!
    expect(waiting.approval).toMatchObject({ approved: false, mine: false, createdByName: 'Riley Rep', canDelete: false })
    expect(seen.find((q) => q.question === 'How many regions?')!.approval?.approved).toBe(true)
  })

  it('lets its creator or a Team Admin delete an unapproved question, nobody else', async () => {
    const mine = (await call<DemoDiscoveryQuestion>('rep', 'POST', '/content/discovery-questions', question('Delete me'))).json.data
    const blocked = await call('otherRep', 'DELETE', `/content/discovery-questions/${mine.id}`)
    expect(blocked.status).toBe(403)
    expect((await call('leader', 'DELETE', `/content/discovery-questions/${mine.id}`)).status).toBe(403)
    expect((await call('rep', 'DELETE', `/content/discovery-questions/${mine.id}`)).status).toBe(200)
    const second = (await call<DemoDiscoveryQuestion>('rep', 'POST', '/content/discovery-questions', question('Delete me too'))).json.data
    expect((await call('teamAdmin', 'DELETE', `/content/discovery-questions/${second.id}`)).status).toBe(200)
  })

  it('never deletes an approved question from here', async () => {
    const approved = (await options('teamAdmin')).discovery.find((q) => q.question === 'How many regions?')!
    const res = await call('teamAdmin', 'DELETE', `/content/discovery-questions/${approved.id}`)
    expect(res.status).toBe(403)
    expect(res.json.error).toBe('errors.demos.content_not_yours')
  })
})

describe('what a demo keeps', () => {
  it('stores the added questions and the text of each answered one, and keeps the text after a delete', async () => {
    const q = (await call<DemoDiscoveryQuestion>('rep', 'POST', '/content/discovery-questions', question('Which SSO do you use?'))).json.data
    const created = await call<DemoSummary>('rep', 'POST', '/', {
      teamId, title: 'Vault demo', noDeal: true, productIds: [productId], meetingMinutes: 30,
      discoveryAnswers: { [q.id]: 'Yes' }, discoveryAdded: [q.id, q.id],
    })
    expect(created.status).toBe(201)
    expect(created.json.data.discoveryAdded).toEqual([q.id])
    expect(created.json.data.discoveryQuestions).toEqual({ [q.id]: 'Which SSO do you use?' })

    expect((await call('rep', 'DELETE', `/content/discovery-questions/${q.id}`)).status).toBe(200)
    const saved = await call<DemoSummary>('rep', 'PATCH', `/${created.json.data.id}`, { discoveryAnswers: { [q.id]: 'No' } })
    expect(saved.status).toBe(200)
    expect(saved.json.data.discoveryAnswers).toEqual({ [q.id]: 'No' })
    expect(saved.json.data.discoveryQuestions).toEqual({ [q.id]: 'Which SSO do you use?' })

    const cleared = await call<DemoSummary>('rep', 'PATCH', `/${created.json.data.id}`, { discoveryAnswers: {} })
    expect(cleared.json.data.discoveryQuestions).toEqual({})
  })
})

describe('what a Demo Template keeps (v1.538.0)', () => {
  it('stores the added questions, without repeats, and replaces them on a change', async () => {
    const q = (await call<DemoDiscoveryQuestion>('rep', 'POST', '/content/discovery-questions', question('Asked from a template?'))).json.data
    const made = await call<{ id: string; discoveryAdded: string[] }>('rep', 'POST', '/templates', { scope: 'personal', name: 'With my question', productIds: [productId], discoveryAdded: [q.id, q.id] })
    expect(made.status).toBe(201)
    expect(made.json.data.discoveryAdded).toEqual([q.id])
    const listed = await call<{ id: string; discoveryAdded: string[] }[]>('rep', 'GET', `/templates?teamId=${teamId}`)
    expect(listed.json.data.find((x) => x.id === made.json.data.id)!.discoveryAdded).toEqual([q.id])
    const renamed = await call<{ discoveryAdded: string[] }>('rep', 'PATCH', `/templates/${made.json.data.id}`, { name: 'Renamed' })
    expect(renamed.json.data.discoveryAdded).toEqual([q.id])
    const cleared = await call<{ discoveryAdded: string[] }>('rep', 'PATCH', `/templates/${made.json.data.id}`, { discoveryAdded: [] })
    expect(cleared.json.data.discoveryAdded).toEqual([])
    expect((await call('rep', 'POST', '/templates', { scope: 'personal', name: 'Bad id', discoveryAdded: ['nope'] })).status).toBe(400)
  })

  it('a demo and a template keep the script, each use case once, and replace it on a change (v1.570.0)', async () => {
    const u1 = '00000000-0000-4000-8000-000000000001'
    const u2 = '00000000-0000-4000-8000-000000000002'
    const st = '00000000-0000-4000-8000-000000000009'
    const script = [{ useCaseId: u2, skipStepIds: [st, st] }, { useCaseId: u1 }, { useCaseId: u2 }]
    const kept = [{ useCaseId: u2, skipStepIds: [st] }, { useCaseId: u1, skipStepIds: [] }]
    const demo = await call<DemoSummary>('rep', 'POST', '/', { teamId, title: 'Scripted', noDeal: true, productIds: [productId], meetingMinutes: 30, script })
    expect(demo.status).toBe(201)
    expect(demo.json.data.script).toEqual(kept)
    const renamed = await call<DemoSummary>('rep', 'PATCH', `/${demo.json.data.id}`, { title: 'Scripted, renamed' })
    expect(renamed.json.data.script).toEqual(kept)
    const cleared = await call<DemoSummary>('rep', 'PATCH', `/${demo.json.data.id}`, { script: [] })
    expect(cleared.json.data.script).toEqual([])
    expect((await call('rep', 'PATCH', `/${demo.json.data.id}`, { script: [{ useCaseId: 'nope' }] })).status).toBe(400)
    // A demo saved with no script has none: it runs every approved use case, as before.
    expect((await call<DemoSummary>('rep', 'POST', '/', { teamId, title: 'Plain', noDeal: true, productIds: [productId] })).json.data.script).toEqual([])

    const made = await call<{ id: string; script: unknown }>('rep', 'POST', '/templates', { scope: 'personal', name: 'With a script', productIds: [productId], script })
    expect(made.status).toBe(201)
    expect(made.json.data.script).toEqual(kept)
    const emptied = await call<{ script: unknown }>('rep', 'PATCH', `/templates/${made.json.data.id}`, { script: [] })
    expect(emptied.json.data.script).toEqual([])
  })
})

describe('adding a pain from Plan a Demo', () => {
  it('saves it for the picked products, unapproved for a contributor', async () => {
    const res = await call<DemoPain>('rep', 'POST', '/content/pains', { teamId, label: 'Audits take weeks', productIds: [productId] })
    expect(res.status).toBe(201)
    expect(res.json.data).toMatchObject({ label: 'Audits take weeks', allProducts: false, productIds: [productId] })
    expect(res.json.data.approval).toMatchObject({ approved: false, mine: true })
    const offered = (await options('otherRep')).pains.find((p) => p.label === 'Audits take weeks')!
    expect(offered.approval).toMatchObject({ approved: false, createdByName: 'Riley Rep', canDelete: false })
  })

  it('refuses a name already used, no product, and a product that is not published', async () => {
    const dup = await call('otherRep', 'POST', '/content/pains', { teamId, label: 'audits take weeks', productIds: [productId] })
    expect(dup.status).toBe(409)
    expect((await call('rep', 'POST', '/content/pains', { teamId, label: 'No product', productIds: [] })).status).toBe(400)
    expect((await call('rep', 'POST', '/content/pains', { teamId, label: 'Draft only', productIds: [draftProductId] })).status).toBe(400)
  })

  it('can be picked on a demo while unapproved, and deleted only by its creator or an admin', async () => {
    const pain = (await options('rep')).pains.find((p) => p.label === 'Audits take weeks')!
    const demo = await call<DemoSummary>('otherRep', 'POST', '/', { teamId, title: 'Pain demo', noDeal: true, productIds: [productId], meetingMinutes: 30, painId: pain.id })
    expect(demo.status).toBe(201)
    expect(demo.json.data.painLabel).toBe('Audits take weeks')
    expect((await call('otherRep', 'DELETE', `/content/pains/${pain.id}`)).status).toBe(403)
    expect((await call('rep', 'DELETE', `/content/pains/${pain.id}`)).status).toBe(200)
    const [kept] = await testDb.select().from(schema.demos).where(eq(schema.demos.id, demo.json.data.id))
    expect(kept!.painLabel).toBe('Audits take weeks')
  })
})

describe('adding an outcome from Plan a Demo (v1.537.0)', () => {
  it('saves it for the picked products, unapproved for a contributor and approved for a leader', async () => {
    const res = await call<DemoPain>('rep', 'POST', '/content/outcomes', { teamId, label: 'A workshop with finance', productIds: [productId] })
    expect(res.status).toBe(201)
    expect(res.json.data).toMatchObject({ label: 'A workshop with finance', allProducts: false, productIds: [productId] })
    expect(res.json.data.approval).toMatchObject({ approved: false, mine: true })
    const leader = await call<DemoPain>('leader', 'POST', '/content/outcomes', { teamId, label: 'Agreement on success criteria', productIds: [productId] })
    expect(leader.json.data.approval?.approved).toBe(true)
    const offered = (await options('otherRep')).outcomes
    expect(offered.find((o) => o.label === 'A workshop with finance')!.approval).toMatchObject({ approved: false, createdByName: 'Riley Rep', canDelete: false })
    expect(offered.find((o) => o.label === 'Agreement on success criteria')!.approval?.approved).toBe(true)
  })

  it('refuses a name already used, no product, another team and a product that is not published', async () => {
    const dup = await call('otherRep', 'POST', '/content/outcomes', { teamId, label: 'a workshop with FINANCE', productIds: [productId] })
    expect([dup.status, dup.json.error]).toEqual([409, 'errors.demos.outcome_duplicate'])
    const none = await call('rep', 'POST', '/content/outcomes', { teamId, label: 'No product', productIds: [] })
    expect([none.status, none.json.error]).toEqual([400, 'errors.demos.outcome_invalid'])
    expect((await call('outsider', 'POST', '/content/outcomes', { teamId, label: 'From outside', productIds: [productId] })).status).toBe(403)
    expect((await call('rep', 'POST', '/content/outcomes', { teamId, label: 'Draft only', productIds: [draftProductId] })).status).toBe(400)
  })

  it('is kept on a demo with its wording, also after it is deleted, until it is unticked', async () => {
    const list = (await options('rep')).outcomes
    const mine = list.find((o) => o.label === 'A workshop with finance')!
    const approved = list.find((o) => o.label === 'Agreement on success criteria')!
    const demo = await call<DemoSummary>('otherRep', 'POST', '/', {
      teamId, title: 'Outcome demo', noDeal: true, productIds: [productId], meetingMinutes: 30,
      expectedOutcomes: ['evaluation'], customOutcomeIds: [mine.id, approved.id, mine.id, crypto.randomUUID()],
    })
    expect(demo.status).toBe(201)
    expect(demo.json.data.expectedOutcomes).toEqual(['evaluation'])
    expect(demo.json.data.customOutcomes).toEqual([{ id: mine.id, label: 'A workshop with finance' }, { id: approved.id, label: 'Agreement on success criteria' }])

    expect((await call('otherRep', 'DELETE', `/content/outcomes/${mine.id}`)).status).toBe(403)
    expect((await call('leader', 'DELETE', `/content/outcomes/${approved.id}`)).json.error).toBe('errors.demos.content_not_yours')
    expect((await call('rep', 'DELETE', `/content/outcomes/${mine.id}`)).status).toBe(200)

    // A save that leaves the outcomes alone, then one that still names the deleted one: the wording stays.
    const untouched = await call<DemoSummary>('otherRep', 'PATCH', `/${demo.json.data.id}`, { title: 'Outcome demo 2' })
    expect(untouched.json.data.customOutcomes).toHaveLength(2)
    const again = await call<DemoSummary>('otherRep', 'PATCH', `/${demo.json.data.id}`, { customOutcomeIds: [mine.id, approved.id] })
    expect(again.json.data.customOutcomes.map((o) => o.label)).toEqual(['A workshop with finance', 'Agreement on success criteria'])
    const unticked = await call<DemoSummary>('otherRep', 'PATCH', `/${demo.json.data.id}`, { customOutcomeIds: [approved.id] })
    expect(unticked.json.data.customOutcomes).toEqual([{ id: approved.id, label: 'Agreement on success criteria' }])
    // Once unticked, a deleted outcome cannot come back.
    const back = await call<DemoSummary>('otherRep', 'PATCH', `/${demo.json.data.id}`, { customOutcomeIds: [mine.id] })
    expect(back.json.data.customOutcomes).toEqual([])
  })
})
