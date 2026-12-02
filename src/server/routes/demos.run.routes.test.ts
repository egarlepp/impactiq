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

  const made = await call<DemoSummary>(ids.rep, 'POST', '', { teamId: ids.team, title: 'Initech', productIds: [ids.vault], meetingMinutes: 30 })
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
    expect(first.json.data!.state).toEqual({ currentStepId: steps[1], stepSeconds: { [steps[0]!]: 61 }, skippedStepIds: [], stepNotes: { [steps[0]!]: 'Asked about audits' }, competitorIds: [] })
    const second = await run(ids.rep, 'PATCH', '', { skippedStepIds: [steps[1], steps[1]] })
    expect(second.json.data!.state).toMatchObject({ currentStepId: steps[1], stepSeconds: { [steps[0]!]: 61 }, skippedStepIds: [steps[1]] })
    expect((await run(ids.rep, 'PATCH', '', { stepSeconds: { [steps[0]!]: -1 } })).json.error).toBe('errors.demos.run_invalid')
    expect((await run(ids.rep, 'PATCH', '', { stepNotes: { [steps[0]!]: 'x'.repeat(2001) } })).status).toBe(400)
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
    // The pause began 90 seconds ago.
    await testDb.update(schema.demos).set({ runPausedAt: new Date(Date.now() - 90_000) }).where(eq(schema.demos.id, ids.demo))
    const resumed = await run(ids.rep, 'POST', '/resume')
    expect(resumed.json.data!.pausedAt).toBeNull()
    expect(resumed.json.data!.pausedSeconds).toBeGreaterThanOrEqual(90)
    expect(resumed.json.data!.pausedSeconds).toBeLessThan(95)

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
    expect((await run(ids.rep, 'POST', '/start')).json.error).toBe('errors.demos.run_closed')
  })

  it('taking an outcome back leaves a demo that was run in progress, and a reviewed demo is not reset', async () => {
    const reviewed = await call<DemoSummary>(ids.rep, 'PATCH', `/${ids.demo}/review`, { outcome: 'landed_well' })
    expect(reviewed.json.data.status).toBe('completed')
    expect((await run(ids.rep, 'POST', '/reset')).json.error).toBe('errors.demos.run_closed')
    const back = await call<DemoSummary>(ids.rep, 'PATCH', `/${ids.demo}/review`, { outcome: null })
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
  })

  it('answers 404 for a demo that does not exist', async () => {
    expect((await call(ids.rep, 'GET', `/${crypto.randomUUID()}/run`)).status).toBe(404)
    expect((await call(ids.rep, 'POST', `/not-an-id/run/start`)).status).toBe(404)
  })
})
