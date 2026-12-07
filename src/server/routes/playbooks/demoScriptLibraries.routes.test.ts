// Playbooks → Open-Ended Questions, Value Statements and Stories (v1.543.0), against pglite.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('../../middleware/playbooks.js', async () => {
  const actual = await vi.importActual<typeof import('../../middleware/playbooks.js')>('../../middleware/playbooks.js')
  const pass = (_req: unknown, _res: unknown, next: () => void) => next()
  return { ...actual, requirePlaybooks: pass }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let vaultId = ''
const ids = { admin: '', rep: '' }
type Who = keyof typeof ids

interface Scoped { id: string; allProducts: boolean; productIds: string[]; approval?: { approved: boolean; canDelete: boolean; canEdit: boolean } }
interface Question extends Scoped { question: string; groupLabel: string }
interface Value extends Scoped { statement: string; kind: string; painIds: string[]; outcomeKeys: string[]; outcomeIds: string[] }
interface Story extends Scoped { title: string; customerProfile: string; situation: string; approach: string; result: string }

async function call<T = unknown>(who: Who, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-user': who },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  // The base library questions every install starts with (migration 0225) are not what these tests are about.
  await testDb.delete(schema.demoOpenQuestions)
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  const [rep] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'rep@example.com', displayName: 'Riley Rep' }).returning()
  ids.admin = admin!.id
  ids.rep = rep!.id
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: rep!.id, role: 'contributor' })
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  vaultId = vault!.id
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demoOutcomesRoutes } = await import('./demoOutcomes.js')
  const { demoPainsRoutes } = await import('./demoPains.js')
  const { demoOpenQuestionsRoutes } = await import('./demoOpenQuestions.js')
  const { demoValueStatementsRoutes } = await import('./demoValueStatements.js')
  const { demoStoriesRoutes } = await import('./demoStories.js')
  const { contentApprovalRoutes } = await import('./approval.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const who = String(req.headers['x-test-user']) as Who
    ;(req as unknown as { user: unknown }).user = { id: ids[who], email: `${who}@example.com`, displayName: who, isAppAdmin: who === 'admin' }
    next()
  })
  for (const r of [demoOutcomesRoutes, demoPainsRoutes, demoOpenQuestionsRoutes, demoValueStatementsRoutes, demoStoriesRoutes]) app.use('/api/playbooks', r)
  app.use('/api/playbooks', contentApprovalRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('Playbooks → Open-Ended Questions', () => {
  let firstId = ''

  it('adds questions under headings, for every product or named ones', async () => {
    const a = await call<Question>('admin', 'POST', '/demo-open-questions', { question: ' What stands out so far? ', groupLabel: 'Reactions' })
    expect(a.status).toBe(201)
    expect(a.json.data).toMatchObject({ question: 'What stands out so far?', groupLabel: 'Reactions', allProducts: true, productIds: [] })
    expect(a.json.data.approval?.approved).toBe(true)
    firstId = a.json.data.id
    const b = await call<Question>('admin', 'POST', '/demo-open-questions', { question: 'How would you restore a file?', allProducts: false, productIds: [vaultId] })
    expect(b.json.data).toMatchObject({ groupLabel: '', productIds: [vaultId] })
    // Headings A to Z; the blank heading sorts first in the list, the page puts it last.
    expect((await call<Question[]>('admin', 'GET', '/demo-open-questions')).json.data.map((q) => q.question)).toEqual(['How would you restore a file?', 'What stands out so far?'])
  })

  it('refuses one that is blank, repeated or for no product', async () => {
    expect((await call('admin', 'POST', '/demo-open-questions', { question: ' ' })).json.error).toBe('errors.demos.open_question_invalid')
    expect((await call('admin', 'POST', '/demo-open-questions', { question: 'Nowhere?', allProducts: false })).json.error).toBe('errors.demos.open_question_invalid')
    expect((await call('admin', 'POST', '/demo-open-questions', { question: 'Missing?', allProducts: false, productIds: [crypto.randomUUID()] })).status).toBe(404)
    const again = await call('admin', 'POST', '/demo-open-questions', { question: 'WHAT STANDS OUT SO FAR?' })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.open_question_duplicate'])
  })

  it('adds the starter set once, skipping what is already there', async () => {
    const items = [
      { groupLabel: 'Reactions', question: 'what stands out so far?' },
      { groupLabel: 'Reactions', question: 'Anything you would change?' },
      { groupLabel: 'Use', question: 'How often would you use this?' },
    ]
    const first = await call<Question[]>('admin', 'POST', '/demo-open-questions/starter', { items })
    expect(first.status).toBe(201)
    expect(first.json.data).toHaveLength(4)
    expect(first.json.data.filter((q) => q.groupLabel === 'Reactions').map((q) => q.question)).toEqual(['What stands out so far?', 'Anything you would change?'])
    const second = await call<Question[]>('admin', 'POST', '/demo-open-questions/starter', { items })
    expect(second.status).toBe(200)
    expect(second.json.data).toHaveLength(4)
    expect((await call('admin', 'POST', '/demo-open-questions/starter', { items: [] })).status).toBe(400)
  })

  it('keeps a contributor\'s question unapproved until it is approved', async () => {
    const mine = await call<Question>('rep', 'POST', '/demo-open-questions', { question: 'Who else should see this?' })
    expect(mine.json.data.approval).toMatchObject({ approved: false, canDelete: true, canEdit: true })
    expect((await call('rep', 'POST', `/approval/open_questions/${mine.json.data.id}`, { approved: true })).status).toBe(403)
    const { approvedScriptLibrary } = await import('../../services/playbooks/scriptLibrary.js')
    expect((await approvedScriptLibrary()).openQuestions.map((q) => q.question)).not.toContain('Who else should see this?')
    expect((await call('admin', 'POST', `/approval/open_questions/${mine.json.data.id}`, { approved: true })).status).toBe(200)
    expect((await approvedScriptLibrary()).openQuestions.map((q) => q.question)).toContain('Who else should see this?')
  })

  it('edits, rescopes and deletes, with an audit row for each change', async () => {
    const edited = await call<Question>('admin', 'PATCH', `/demo-open-questions/${firstId}`, { groupLabel: 'First reactions', scope: { allProducts: false, productIds: [vaultId] } })
    expect(edited.json.data).toMatchObject({ groupLabel: 'First reactions', allProducts: false, productIds: [vaultId] })
    expect((await call('admin', 'PATCH', `/demo-open-questions/${firstId}`, { scope: { allProducts: false, productIds: [] } })).status).toBe(400)
    expect((await call('admin', 'PATCH', `/demo-open-questions/${firstId}`, { question: 'Anything you would change?' })).status).toBe(409)
    expect((await call('admin', 'DELETE', `/demo-open-questions/${firstId}`)).status).toBe(200)
    expect((await call('admin', 'DELETE', `/demo-open-questions/${firstId}`)).status).toBe(404)
    const actions = (await testDb.select().from(schema.auditEvents)).map((a) => a.action)
    for (const a of ['demo_open_question.create', 'demo_open_question.update', 'demo_open_question.delete']) expect(actions).toContain(a)
  })
})

describe('Playbooks → Value Statements', () => {
  let valueId = ''
  let painId = ''
  let outcomeId = ''

  it('adds a business or technology statement tied to pains and outcomes', async () => {
    painId = (await call<{ id: string }>('admin', 'POST', '/demo-pains', { label: 'Restores take days' })).json.data.id
    outcomeId = (await call<{ id: string }>('admin', 'POST', '/demo-outcomes', { label: 'A restore test' })).json.data.id
    const created = await call<Value>('admin', 'POST', '/demo-value-statements', {
      statement: 'A restore takes minutes, not days.', kind: 'technology',
      // An unknown pain is dropped; a repeated one is kept once.
      links: { painIds: [painId, painId, crypto.randomUUID()], outcomeKeys: ['proposal', 'evaluation'], outcomeIds: [outcomeId] },
    })
    expect(created.status).toBe(201)
    expect(created.json.data).toMatchObject({ kind: 'technology', painIds: [painId], outcomeKeys: ['evaluation', 'proposal'], outcomeIds: [outcomeId], allProducts: true })
    valueId = created.json.data.id
    const plain = await call<Value>('admin', 'POST', '/demo-value-statements', { statement: 'Audits pass first time.', allProducts: false, productIds: [vaultId] })
    expect(plain.json.data).toMatchObject({ kind: 'business', painIds: [], outcomeKeys: [], outcomeIds: [], productIds: [vaultId] })
    // Business first, then technology.
    expect((await call<Value[]>('admin', 'GET', '/demo-value-statements')).json.data.map((v) => v.kind)).toEqual(['business', 'technology'])
  })

  it('refuses a blank, repeated or wrongly typed statement', async () => {
    expect((await call('admin', 'POST', '/demo-value-statements', { statement: '' })).json.error).toBe('errors.demos.value_statement_invalid')
    expect((await call('admin', 'POST', '/demo-value-statements', { statement: 'Faster', kind: 'sales' })).status).toBe(400)
    expect((await call('admin', 'POST', '/demo-value-statements', { statement: 'Faster', links: { outcomeKeys: ['nope'] } })).status).toBe(400)
    const again = await call('admin', 'POST', '/demo-value-statements', { statement: 'audits pass first time.' })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.value_statement_duplicate'])
  })

  it('replaces the ties on an edit and loses a tie when its pain is deleted', async () => {
    const edited = await call<Value>('admin', 'PATCH', `/demo-value-statements/${valueId}`, { kind: 'business', links: { painIds: [painId], outcomeKeys: [], outcomeIds: [] } })
    expect(edited.json.data).toMatchObject({ kind: 'business', painIds: [painId], outcomeKeys: [], outcomeIds: [] })
    // An edit that does not name the ties leaves them alone.
    expect((await call<Value>('admin', 'PATCH', `/demo-value-statements/${valueId}`, { statement: 'A restore takes minutes.' })).json.data.painIds).toEqual([painId])
    const { approvedScriptLibrary } = await import('../../services/playbooks/scriptLibrary.js')
    expect((await approvedScriptLibrary()).valueStatements.find((v) => v.id === valueId)?.painLabels).toEqual(['Restores take days'])
    expect((await call('admin', 'DELETE', `/demo-pains/${painId}`)).status).toBe(200)
    expect((await call<Value[]>('admin', 'GET', '/demo-value-statements')).json.data.find((v) => v.id === valueId)?.painIds).toEqual([])
  })

  it('follows the approval rule and deletes', async () => {
    const mine = await call<Value>('rep', 'POST', '/demo-value-statements', { statement: 'New hires are productive in a week.' })
    expect(mine.json.data.approval?.approved).toBe(false)
    expect((await call('admin', 'POST', `/approval/value_statements/${mine.json.data.id}`, { approved: true })).status).toBe(200)
    expect((await call('admin', 'DELETE', `/demo-value-statements/${valueId}`)).status).toBe(200)
    expect(await testDb.select().from(schema.demoValueStatementLinks)).toHaveLength(0)
  })
})

describe('Playbooks → Stories', () => {
  let storyId = ''

  it('adds a story with its parts, A to Z by title', async () => {
    const created = await call<Story>('admin', 'POST', '/demo-stories', {
      title: 'Month-end in two days', customerProfile: 'A regional distributor', situation: 'Eight days of spreadsheets.', approach: 'One dashboard.', result: 'Ready on day two.',
      allProducts: false, productIds: [vaultId],
    })
    expect(created.status).toBe(201)
    expect(created.json.data).toMatchObject({ title: 'Month-end in two days', customerProfile: 'A regional distributor', result: 'Ready on day two.', productIds: [vaultId] })
    storyId = created.json.data.id
    await call('admin', 'POST', '/demo-stories', { title: 'A first pilot', result: 'Two more teams joined.' })
    expect((await call<Story[]>('admin', 'GET', '/demo-stories')).json.data.map((s) => s.title)).toEqual(['A first pilot', 'Month-end in two days'])
  })

  it('needs a title and a situation or a result', async () => {
    expect((await call('admin', 'POST', '/demo-stories', { title: '', result: 'x' })).json.error).toBe('errors.demos.story_invalid')
    expect((await call('admin', 'POST', '/demo-stories', { title: 'Only a title', approach: 'Something' })).json.error).toBe('errors.demos.story_invalid')
    const again = await call('admin', 'POST', '/demo-stories', { title: 'a first pilot', situation: 'x' })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.story_duplicate'])
    // An edit can't empty both either.
    expect((await call('admin', 'PATCH', `/demo-stories/${storyId}`, { situation: '', result: '' })).status).toBe(400)
    expect((await call<Story>('admin', 'PATCH', `/demo-stories/${storyId}`, { situation: '' })).json.data.situation).toBe('')
  })

  it('follows the approval rule, rescopes and deletes', async () => {
    const mine = await call<Story>('rep', 'POST', '/demo-stories', { title: 'A hand-over in an afternoon', situation: 'The one expert was leaving.' })
    expect(mine.json.data.approval).toMatchObject({ approved: false, canDelete: true })
    expect((await call('rep', 'POST', `/approval/stories/${mine.json.data.id}`, { approved: true })).status).toBe(403)
    expect((await call('rep', 'DELETE', `/demo-stories/${mine.json.data.id}`)).status).toBe(200)
    expect((await call<Story>('admin', 'PATCH', `/demo-stories/${storyId}`, { scope: { allProducts: true, productIds: [] } })).json.data).toMatchObject({ allProducts: true, productIds: [] })
    expect((await call('admin', 'DELETE', `/demo-stories/${storyId}`)).status).toBe(200)
    const actions = (await testDb.select().from(schema.auditEvents)).map((a) => a.action)
    for (const a of ['demo_story.create', 'demo_story.update', 'demo_story.delete']) expect(actions).toContain(a)
  })
})
