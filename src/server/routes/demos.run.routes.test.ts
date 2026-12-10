// Demos, phase 4 (v1.503.0), against pglite: running a demo. Starting, saving
// where the presenter is, pausing, ending and resetting a run, and who reads
// what of it.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoDetail, DemoSummary } from '../../shared/demoRecord.js'
import type { DemoRun, DemoRunView } from '../../shared/demoRun.js'
import type { DocSearchHit } from '../../shared/docSources.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { rep: '', peer: '', outsider: '', team: '', vault: '', shield: '', other: '', demo: '' }
let steps: string[] = []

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

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  ids.team = team!.id
  ids.rep = await user('Run Rep')
  ids.peer = await user('Run Peer')
  ids.outsider = await user('Run Outsider')
  await testDb.insert(schema.teamMembers).values([
    { teamId: ids.team, userId: ids.rep, role: 'contributor' },
    { teamId: ids.team, userId: ids.peer, role: 'contributor' },
  ])
  const product = async (name: string) => {
    const [row] = await testDb.insert(schema.products).values({ name, demoStatus: 'published' }).returning()
    await testDb.insert(schema.productTeams).values({ productId: row!.id, teamId: ids.team })
    return row!.id
  }
  ids.vault = await product('Acme Vault')
  ids.shield = await product('Acme Shield')
  ids.other = await product('Acme Elsewhere')
  await testDb.insert(schema.demoSteps).values([
    { productId: ids.vault, position: 0, title: 'Welcome', durationMinutes: 5, role: 'opening', optional: false },
    { productId: ids.vault, position: 1, title: 'Restore', durationMinutes: 10, role: 'core', optional: false },
    { productId: ids.vault, position: 2, title: 'Close', durationMinutes: 5, role: 'closing', optional: false },
  ])
  const answer = async (question: string, allProducts: boolean, productId?: string) => {
    const [row] = await testDb.insert(schema.demoRescueAnswers).values({ question, answer: `Answer to ${question}`, keywords: [], allProducts }).returning()
    if (productId) await testDb.insert(schema.demoRescueAnswerProducts).values({ answerId: row!.id, productId })
  }
  await answer('Does it work offline?', true)
  await answer('How fast is a restore?', false, ids.vault)
  await answer('Which regions?', false, ids.other)
  await answer('Left with no product', false)

  const { setDemosSettings } = await import('../services/demos/settings.js')
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await setDemosSettings({ enabled: true })

  const made = await call<DemoSummary>(ids.rep, 'POST', '', { teamId: ids.team, title: 'Initech', noDeal: true, productIds: [ids.vault], meetingMinutes: 30 })
  expect(made.status).toBe(201)
  ids.demo = made.json.data.id
  const detail = await call<DemoDetail>(ids.rep, 'GET', `/${ids.demo}`)
  steps = detail.json.data.plan.steps.map((s) => s.id)
  expect(steps).toHaveLength(3)
})

const run = (as: string, method: string, path = '', body?: unknown) => call<DemoRun | null>(as, method, `/${ids.demo}/run${path}`, body)

describe('running a demo', () => {
  it('has no run before it starts, and offers the Rescue Me answers of its products only', async () => {
    const res = await call<DemoRunView>(ids.rep, 'GET', `/${ids.demo}/run`)
    expect(res.status).toBe(200)
    expect(res.json.data.run).toBeNull()
    expect(res.json.data.rescue.map((a) => a.question).sort()).toEqual(['Does it work offline?', 'How fast is a restore?'])
    expect((await run(ids.rep, 'PATCH', '', { currentStepId: steps[0] })).json.error).toBe('errors.demos.run_not_running')
    expect((await run(ids.rep, 'POST', '/pause')).status).toBe(409)
  })

  it('is started, saved, paused and ended by its owner only', async () => {
    for (const [method, path] of [['POST', '/start'], ['PATCH', ''], ['POST', '/pause'], ['POST', '/resume'], ['POST', '/end'], ['POST', '/reset']] as const) {
      expect([path, (await run(ids.peer, method, path, {})).status]).toEqual([path, 403])
      expect([path, (await run(ids.outsider, method, path, {})).status]).toEqual([path, 403])
    }
  })

  it('starts the clock and marks the demo in progress; a second start changes nothing', async () => {
    const started = await run(ids.rep, 'POST', '/start')
    expect(started.status).toBe(200)
    expect(started.json.data).toMatchObject({ endedAt: null, pausedAt: null, pausedSeconds: 0, pauseCount: 0, state: { currentStepId: null, skippedStepIds: [] } })
    const again = await run(ids.rep, 'POST', '/start')
    expect(again.json.data!.startedAt).toBe(started.json.data!.startedAt)
    const summary = (await call<DemoDetail>(ids.rep, 'GET', `/${ids.demo}`)).json.data
    expect(summary.status).toBe('in_progress')
    expect(summary.runStartedAt).toBe(started.json.data!.startedAt)
    expect(summary.runEndedAt).toBeNull()
    // A demo being run is no longer edited.
    expect((await call(ids.rep, 'PATCH', `/${ids.demo}`, { title: 'Initech 2' })).status).not.toBe(200)
  })

  it('saves only what was sent, and cleans it', async () => {
    const first = await run(ids.rep, 'PATCH', '', { currentStepId: steps[1], stepSeconds: { [steps[0]!]: 61.4 }, stepNotes: { [steps[0]!]: 'Asked about audits', [steps[1]!]: '   ' } })
    expect(first.json.data!.state).toMatchObject({ currentStepId: steps[1], stepSeconds: { [steps[0]!]: 61 }, skippedStepIds: [], stepNotes: { [steps[0]!]: 'Asked about audits' }, competitorIds: [], absentPeople: [] })
    const second = await run(ids.rep, 'PATCH', '', { skippedStepIds: [steps[1], steps[1]] })
    expect(second.json.data!.state).toMatchObject({ currentStepId: steps[1], stepSeconds: { [steps[0]!]: 61 }, skippedStepIds: [steps[1]] })
    expect((await run(ids.rep, 'PATCH', '', { stepSeconds: { [steps[0]!]: -1 } })).json.error).toBe('errors.demos.run_invalid')
    expect((await run(ids.rep, 'PATCH', '', { stepNotes: { [steps[0]!]: 'x'.repeat(2001) } })).status).toBe(400)
  })

  it('records each move to another step for the timeline, at the server\'s clock, and who is not on the call (v1.569.0)', async () => {
    const kinds = (r: { json: { data: DemoRun | null } }) => r.json.data!.state.events.map((e) => [e.kind, e.stepId ?? null])
    // The save above moved to the second step: one dot so far.
    const same = await run(ids.rep, 'PATCH', '', { currentStepId: steps[1] })
    expect(kinds(same)).toEqual([['step', steps[1]]])
    // Events a client sends are not taken; only the move itself is recorded.
    const moved = await run(ids.rep, 'PATCH', '', { currentStepId: steps[0], events: [{ at: '2020-01-01T00:00:00.000Z', kind: 'pause' }] })
    expect(kinds(moved)).toEqual([['step', steps[1]], ['step', steps[0]]])
    expect(Date.now() - Date.parse(moved.json.data!.state.events[1]!.at)).toBeLessThan(60_000)
    const back = await run(ids.rep, 'PATCH', '', { currentStepId: steps[1], stepNotes: { [steps[0]!]: 'Asked about audits' } })
    expect(kinds(back)).toHaveLength(3)
    expect(back.json.data!.state.stepSeconds).toEqual({ [steps[0]!]: 61 })

    const absent = await run(ids.rep, 'PATCH', '', { absentPeople: ['customer:dana lee', 'customer:dana lee', 'partner:sam ortiz'] })
    expect(absent.json.data!.state.absentPeople).toEqual(['customer:dana lee', 'partner:sam ortiz'])
    expect(absent.json.data!.state.events).toHaveLength(3)
    expect((await run(ids.rep, 'PATCH', '', { absentPeople: ['x'.repeat(161)] })).status).toBe(400)
    expect((await run(ids.rep, 'PATCH', '', { absentPeople: [] })).json.data!.state.absentPeople).toEqual([])
  })

  it('shows a teammate the run without the presenter\'s step notes', async () => {
    const res = await call<DemoRunView>(ids.peer, 'GET', `/${ids.demo}/run`)
    expect(res.json.data.run!.state.stepSeconds).toEqual({ [steps[0]!]: 61 })
    expect(res.json.data.run!.state.stepNotes).toEqual({})
    expect((await call(ids.outsider, 'GET', `/${ids.demo}/run`)).status).toBe(403)
  })

  it('counts paused time apart, and ending closes a pause still open', async () => {
    const paused = await run(ids.rep, 'POST', '/pause')
    expect(paused.json.data).toMatchObject({ pauseCount: 1 })
    expect(paused.json.data!.pausedAt).not.toBeNull()
    expect((await run(ids.rep, 'POST', '/pause')).json.data!.pauseCount).toBe(1)
    // One pause dot, however often Pause is clicked.
    expect(paused.json.data!.state.events.at(-1)).toMatchObject({ kind: 'pause' })
    expect((await run(ids.rep, 'POST', '/pause')).json.data!.state.events.filter((e) => e.kind === 'pause')).toHaveLength(1)
    // The pause began 90 seconds ago.
    await testDb.update(schema.demos).set({ runPausedAt: new Date(Date.now() - 90_000) }).where(eq(schema.demos.id, ids.demo))
    const resumed = await run(ids.rep, 'POST', '/resume')
    expect(resumed.json.data!.pausedAt).toBeNull()
    expect(resumed.json.data!.pausedSeconds).toBeGreaterThanOrEqual(90)
    expect(resumed.json.data!.pausedSeconds).toBeLessThan(95)
    expect(resumed.json.data!.state.events.slice(-2).map((e) => e.kind)).toEqual(['pause', 'resume'])

    await run(ids.rep, 'POST', '/pause')
    await testDb.update(schema.demos).set({ runPausedAt: new Date(Date.now() - 30_000) }).where(eq(schema.demos.id, ids.demo))
    const ended = await run(ids.rep, 'POST', '/end')
    expect(ended.json.data!.endedAt).not.toBeNull()
    expect(ended.json.data!.pausedAt).toBeNull()
    expect(ended.json.data!.pausedSeconds).toBeGreaterThanOrEqual(120)
    expect(ended.json.data!.pauseCount).toBe(2)
    expect((await run(ids.rep, 'POST', '/pause')).json.error).toBe('errors.demos.run_not_running')
  })

  it('keeps the clock closed after the end, but a step note can still be finished', async () => {
    const res = await run(ids.rep, 'PATCH', '', { currentStepId: steps[2], stepSeconds: { [steps[0]!]: 999 }, stepNotes: { [steps[0]!]: 'Asked about audits and retention' } })
    expect(res.json.data!.state).toMatchObject({ currentStepId: steps[1], stepSeconds: { [steps[0]!]: 61 }, stepNotes: { [steps[0]!]: 'Asked about audits and retention' } })
    // No dot is added once the run has ended, and who was on the call is closed with it.
    expect(res.json.data!.state.events.at(-1)).toMatchObject({ kind: 'pause' })
    expect((await run(ids.rep, 'PATCH', '', { absentPeople: ['customer:dana lee'] })).json.data!.state.absentPeople).toEqual([])
    expect((await run(ids.rep, 'POST', '/start')).json.error).toBe('errors.demos.run_closed')
  })

  it('taking the review back leaves a demo that was run in progress, and a reviewed demo is not reset', async () => {
    const reviewed = await call<DemoSummary>(ids.rep, 'PATCH', `/${ids.demo}/review`, { disposition: 'no_show' })
    expect(reviewed.json.data.status).toBe('completed')
    expect((await run(ids.rep, 'POST', '/reset')).json.error).toBe('errors.demos.run_closed')
    const back = await call<DemoSummary>(ids.rep, 'PATCH', `/${ids.demo}/review`, { disposition: null })
    expect(back.json.data.status).toBe('in_progress')
    expect(back.json.data.runEndedAt).not.toBeNull()
  })

  it('reset throws the run away and puts the demo back to planned', async () => {
    const reset = await run(ids.rep, 'POST', '/reset')
    expect(reset.status).toBe(200)
    expect(reset.json.data).toBeNull()
    const summary = (await call<DemoDetail>(ids.rep, 'GET', `/${ids.demo}`)).json.data
    expect([summary.status, summary.runStartedAt, summary.runEndedAt]).toEqual(['planned', null, null])
    const started = await run(ids.rep, 'POST', '/start')
    expect(started.json.data!.state.stepSeconds).toEqual({})
    expect(started.json.data!.state.events).toEqual([])
  })

  it('answers 404 for a demo that does not exist', async () => {
    expect((await call(ids.rep, 'GET', `/${crypto.randomUUID()}/run`)).status).toBe(404)
    expect((await call(ids.rep, 'POST', `/not-an-id/run/start`)).status).toBe(404)
  })
})

// v1.510.0: Rescue Me also reads the documentation copied for the demo's products.
describe('Rescue Me from the documentation', () => {
  const docs = (as: string, q: string) => call<DocSearchHit[]>(as, 'GET', `/${ids.demo}/run/docs?q=${encodeURIComponent(q)}`)

  async function source(name: string, opts: { allProducts: boolean; productIds?: string[]; enabled?: boolean }, heading: string, body: string) {
    const [src] = await testDb.insert(schema.docSources).values({
      name, location: 'acme/docs', allProducts: opts.allProducts, enabled: opts.enabled ?? true, pageCount: 1,
    }).returning()
    if (opts.productIds?.length) await testDb.insert(schema.docSourceProducts).values(opts.productIds.map((productId) => ({ sourceId: src!.id, productId })))
    const [page] = await testDb.insert(schema.docPages).values({
      sourceId: src!.id, path: `${name}.md`, url: `https://example.com/${encodeURIComponent(name)}`, title: `${name} guide`, revision: 'r1', bytes: body.length, fetchedAt: new Date(),
    }).returning()
    await testDb.insert(schema.docChunks).values({ pageId: page!.id, sourceId: src!.id, position: 0, heading, body })
  }

  it('says there is none until a source covers the demo, then searches only those sources', async () => {
    expect((await call<DemoRunView>(ids.rep, 'GET', `/${ids.demo}/run`)).json.data.docs).toBe(false)
    // A source for a product the demo does not show, and a switched-off one, never count.
    await source('Other product', { allProducts: false, productIds: [ids.other] }, 'Retention windows', 'Retention is kept for ninety days on the other product.')
    await source('Switched off', { allProducts: true, enabled: false }, 'Retention windows', 'Retention is switched off here.')
    expect((await call<DemoRunView>(ids.rep, 'GET', `/${ids.demo}/run`)).json.data.docs).toBe(false)
    expect((await docs(ids.rep, 'retention')).json.data).toEqual([])

    await source('Vault docs', { allProducts: false, productIds: [ids.vault] }, 'Retention windows', 'Vault keeps every backup for thirty days by default.')
    await source('Platform docs', { allProducts: true }, 'Single sign-on', 'Every person signs in with single sign-on. Retention of sessions is eight hours.')
    expect((await call<DemoRunView>(ids.rep, 'GET', `/${ids.demo}/run`)).json.data.docs).toBe(true)

    const found = await docs(ids.rep, 'retention')
    expect(found.status).toBe(200)
    expect(found.json.data.map((h) => h.sourceName).sort()).toEqual(['Platform docs', 'Vault docs'])
    // The heading match ranks first, and the passage marks the matched word.
    expect(found.json.data[0]!.sourceName).toBe('Vault docs')
    expect(found.json.data[0]!.url).toBe('https://example.com/Vault%20docs')
    expect(found.json.data.find((h) => h.sourceName === 'Platform docs')!.snippet).toContain('⟦Retention⟧')
  })

  it('is open to anyone who can read the demo and to nobody else, and needs a question', async () => {
    expect((await docs(ids.peer, 'single sign-on')).json.data.map((h) => h.heading)).toEqual(['Single sign-on'])
    expect((await docs(ids.outsider, 'retention')).status).not.toBe(200)
    expect((await docs(ids.rep, '   ')).status).toBe(400)
  })
})

describe('the script on a step (v1.568.0)', () => {
  it('sends what each approved use case of the demo\'s products picked, approved and on offer only, in its order', async () => {
    const view = () => call<DemoRunView>(ids.rep, 'GET', `/${ids.demo}/run`)
    expect((await view()).json.data.scripts).toEqual([])

    const [shown] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 0, title: 'Restore in minutes' }).returning()
    const [waiting] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 1, title: 'Not approved', approvedAt: null }).returning()
    const [elsewhere] = await testDb.insert(schema.demoUseCases).values({ productId: ids.other, position: 0, title: 'Another product' }).returning()
    const [bare] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 2, title: 'Picked nothing' }).returning()
    const [tech] = await testDb.insert(schema.demoValueStatements).values({ statement: 'Restores run from any snapshot', kind: 'technology' }).returning()
    const [biz] = await testDb.insert(schema.demoValueStatements).values({ statement: 'Nobody waits a day for a file', kind: 'business' }).returning()
    const [pending] = await testDb.insert(schema.demoValueStatements).values({ statement: 'Not approved yet', approvedAt: null }).returning()
    const [otherOnly] = await testDb.insert(schema.demoValueStatements).values({ statement: 'For another product', allProducts: false }).returning()
    await testDb.insert(schema.demoValueStatementProducts).values({ valueId: otherOnly!.id, productId: ids.other })
    const [story] = await testDb.insert(schema.demoStories).values({ title: 'A regional bank', situation: 'Restores took a day', result: 'Now ten minutes' }).returning()
    const [question] = await testDb.insert(schema.demoOpenQuestions).values({ question: 'What would make this a clear win?' }).returning()
    const link = (useCaseId: string, position: number, pick: { valueId?: string; storyId?: string; questionId?: string }) =>
      testDb.insert(schema.demoUseCaseLinks).values({ useCaseId, position, ...pick })
    await link(shown!.id, 0, { valueId: tech!.id })
    await link(shown!.id, 1, { valueId: pending!.id })
    await link(shown!.id, 2, { valueId: biz!.id })
    await link(shown!.id, 3, { valueId: otherOnly!.id })
    await link(shown!.id, 4, { storyId: story!.id })
    await link(shown!.id, 5, { questionId: question!.id })
    await link(waiting!.id, 0, { valueId: biz!.id })
    await link(elsewhere!.id, 0, { valueId: biz!.id })

    try {
      const res = await view()
      expect(res.json.data.scripts).toEqual([{
        useCaseId: shown!.id,
        values: [{ id: tech!.id, statement: 'Restores run from any snapshot', kind: 'technology' }, { id: biz!.id, statement: 'Nobody waits a day for a file', kind: 'business' }],
        stories: [{ id: story!.id, title: 'A regional bank', customerProfile: '', situation: 'Restores took a day', approach: '', result: 'Now ten minutes' }],
        questions: [{ id: question!.id, question: 'What would make this a clear win?' }],
        stepQuestions: [],
      }])
      // A teammate who can read the demo reads the same script; an outsider reads nothing.
      expect((await call<DemoRunView>(ids.peer, 'GET', `/${ids.demo}/run`)).json.data.scripts).toHaveLength(1)
      expect((await call(ids.outsider, 'GET', `/${ids.demo}/run`)).status).not.toBe(200)
    } finally {
      for (const u of [shown, waiting, elsewhere, bare]) await testDb.delete(schema.demoUseCases).where(eq(schema.demoUseCases.id, u!.id))
      for (const v of [tech, biz, pending, otherOnly]) await testDb.delete(schema.demoValueStatements).where(eq(schema.demoValueStatements.id, v!.id))
      await testDb.delete(schema.demoStories).where(eq(schema.demoStories.id, story!.id))
      await testDb.delete(schema.demoOpenQuestions).where(eq(schema.demoOpenQuestions.id, question!.id))
    }
  })

  it('sends only the use cases the demo\'s script picked, in its order (v1.585.0)', async () => {
    const view = () => call<DemoRunView>(ids.rep, 'GET', `/${ids.demo}/run`)
    const [first] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 0, title: 'Opens the demo' }).returning()
    const [second] = await testDb.insert(schema.demoUseCases).values({ productId: ids.vault, position: 1, title: 'Picked' }).returning()
    const [shared] = await testDb.insert(schema.demoUseCases).values({ productId: null, position: 0, title: 'For every product' }).returning()
    const [question] = await testDb.insert(schema.demoOpenQuestions).values({ question: 'What would you change?' }).returning()
    for (const u of [first, second, shared]) await testDb.insert(schema.demoUseCaseLinks).values({ useCaseId: u!.id, position: 0, questionId: question!.id })
    const steps = await testDb.insert(schema.demoSteps).values([
      { productId: ids.vault, useCaseId: first!.id, position: 90, title: 'Hello', durationMinutes: 2, role: 'opening' as const },
      { productId: ids.vault, useCaseId: second!.id, position: 91, title: 'Show it', durationMinutes: 5 },
      { productId: null, useCaseId: shared!.id, position: 0, title: 'Agree the goal', durationMinutes: 3 },
    ]).returning()
    try {
      // With no script every approved use case told in the demo is sent, the All products ones first.
      expect((await view()).json.data.scripts.map((x) => x.useCaseId)).toEqual([shared!.id, first!.id, second!.id])
      // The opening step's use case is not picked, so its script is not part of the demo.
      await testDb.update(schema.demos).set({ script: [{ useCaseId: second!.id, skipStepIds: [] }, { useCaseId: shared!.id, skipStepIds: [] }, { useCaseId: first!.id, skipStepIds: [] }] }).where(eq(schema.demos.id, ids.demo))
      expect((await view()).json.data.scripts.map((x) => x.useCaseId)).toEqual([second!.id, shared!.id])
    } finally {
      await testDb.update(schema.demos).set({ script: [] }).where(eq(schema.demos.id, ids.demo))
      for (const st of steps) await testDb.delete(schema.demoSteps).where(eq(schema.demoSteps.id, st.id))
      for (const u of [first, second, shared]) await testDb.delete(schema.demoUseCases).where(eq(schema.demoUseCases.id, u!.id))
      await testDb.delete(schema.demoOpenQuestions).where(eq(schema.demoOpenQuestions.id, question!.id))
    }
  })
})
