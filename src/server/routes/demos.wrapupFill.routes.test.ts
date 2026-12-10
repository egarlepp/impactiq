// Filling the wrap-up from the demo's attached transcript (v1.507.0, v1.583.0) against pglite, with the
// AI provider mocked: owner only, one AI call per click whatever is ticked,
// only the ticked fields come back, and the team's AI switch is respected.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../services/ai/adapters.js'
import type { DemoWrapupFillResult, DemoWrapupView } from '../../shared/demoWrapup.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
const callProvider = vi.fn<(p: unknown, call: ProviderCall) => Promise<ProviderOutcome>>()
vi.mock('../services/ai/adapters.js', () => ({ callProvider: (p: unknown, call: ProviderCall) => callProvider(p, call) }))

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function call<T>(as: string, method: string, path: string, body?: unknown) {
  currentUserId = as
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

const ok = (payload: unknown): ProviderOutcome => ({ status: 'ok', text: JSON.stringify(payload), inputTokens: 100, outputTokens: 50 })
const TRANSCRIPT = ['Dana Lee: You said restores take a day, so I will start there.', 'Sam Roe: Good. We also looked at Globex Backup. Send us pricing by Friday.'].join('\n').repeat(3)

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  const providers = await import('../services/ai/providers.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  await testDb.insert(schema.aiProviders).values({
    kind: 'anthropic', name: 'Claude', model: 'test-model', isActive: true, isDefault: true,
    inputPricePerMTok: '1', outputPricePerMTok: '1',
  })
  await providers.saveAiSettings({ enabled: true, monthlyBudgetUsd: null, budgetAlertSentFor: null, disabledFeatures: [] })
  providers.clearAiCache()
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json({ limit: '1mb' }))
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

beforeEach(() => { callProvider.mockReset() })

async function seed(aiOn = true) {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}`, aiNotesEnabled: aiOn }).returning()
  const mkUser = async (name: string) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role: 'contributor' })
    return u!
  }
  const owner = await mkUser('Owner')
  const peer = await mkUser('Peer')
  const [demo] = await testDb.insert(schema.demos).values({ userId: owner.id, teamId: team!.id, title: 'Hooli, operations', painLabel: 'Slow restores' }).returning()
  return { owner, peer, demo: demo! }
}

/** The owner attaches the call transcript to the demo (v1.583.0), as the Call transcript card does. */
async function attach(ownerId: string, demoId: string, text = TRANSCRIPT) {
  return call(ownerId, 'PUT', `/${demoId}/transcript`, { kind: 'paste', text })
}

describe('filling the wrap-up from a transcript', () => {
  it('tells the owner whether a fill can run, and nobody else', async () => {
    const { owner, peer, demo } = await seed()
    expect((await call<DemoWrapupView>(owner.id, 'GET', `/${demo.id}/wrapup`)).json.data).toEqual({ canFill: true, blockedReason: null, hasTranscript: false })
    expect((await call(peer.id, 'GET', `/${demo.id}/wrapup`)).status).toBe(403)
    expect((await call(peer.id, 'POST', `/${demo.id}/wrapup/fill`, { parts: ['summary'] })).status).toBe(403)
    expect((await attach(owner.id, demo.id)).status).toBe(200)
    expect((await call<DemoWrapupView>(owner.id, 'GET', `/${demo.id}/wrapup`)).json.data.hasTranscript).toBe(true)
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('makes one AI call for all ticked fields and returns only those', async () => {
    const { owner, demo } = await seed()
    callProvider.mockResolvedValueOnce(ok({
      summary: '  Showed one restore end to end.  ', nextStep: 'Send pricing by Friday.',
      followUps: ['Send pricing', ''], competitors: ['Globex Backup'], extra: 'ignored',
    }))
    await attach(owner.id, demo.id)
    const res = await call<DemoWrapupFillResult>(owner.id, 'POST', `/${demo.id}/wrapup/fill`, { parts: ['competitors', 'summary'] })
    expect(res.status).toBe(200)
    expect(callProvider).toHaveBeenCalledTimes(1)
    expect(res.json.data).toEqual({ fields: { summary: 'Showed one restore end to end.', competitors: ['Globex Backup'] }, truncated: false })
    const prompt = callProvider.mock.calls[0]![1]
    expect(prompt.feature).toBe('demo_wrapup')
    expect(prompt.user).toContain('Demo: Hooli, operations')
    expect(prompt.user).toContain('"summary"')
    expect(prompt.user).not.toContain('"nextStep"')
    expect(prompt.user).toContain('Globex Backup')
    // The draft is not saved: the demo row is as it was.
    const [row] = await testDb.select().from(schema.demos)
    expect(JSON.stringify(row)).not.toContain('Globex')
  })

  it('refuses a bad request and a demo with no transcript attached without calling the AI', async () => {
    const { owner, demo } = await seed()
    const fill = (body: unknown) => call<DemoWrapupFillResult>(owner.id, 'POST', `/${demo.id}/wrapup/fill`, body)
    expect((await fill({ parts: [] })).status).toBe(400)
    expect((await fill({ parts: ['run'] })).status).toBe(400)
    expect((await fill({ parts: ['summary'] })).json.error).toBe('errors.demo_assessment.no_transcript')
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('answers a failed read as an error and stays off when the team has AI off', async () => {
    const on = await seed()
    await attach(on.owner.id, on.demo.id)
    callProvider.mockResolvedValueOnce({ status: 'ok', text: 'not json', inputTokens: 1, outputTokens: 1 })
    expect((await call(on.owner.id, 'POST', `/${on.demo.id}/wrapup/fill`, { parts: ['summary'] })).json.error).toBe('errors.demo_assessment.failed')
    callProvider.mockReset()
    const off = await seed(false)
    await attach(off.owner.id, off.demo.id)
    expect((await call<DemoWrapupView>(off.owner.id, 'GET', `/${off.demo.id}/wrapup`)).json.data).toMatchObject({ canFill: false, blockedReason: 'team_off' })
    expect((await call(off.owner.id, 'POST', `/${off.demo.id}/wrapup/fill`, { parts: ['summary'] })).json.error).toBe('errors.demo_assessment.team_off')
    expect(callProvider).not.toHaveBeenCalled()
  })
})
