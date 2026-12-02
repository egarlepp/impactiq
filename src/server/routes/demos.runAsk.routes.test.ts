// Ask AI in Rescue Me (v1.511.0) against pglite, with the AI provider mocked:
// owner only, one AI call per click over what Find shows, none when nothing
// was found, and the team's AI switch is respected.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../services/ai/adapters.js'
import type { DemoRunAskResult, DemoRunView } from '../../shared/demoRun.js'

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

async function seed(opts: { aiOn?: boolean; content?: boolean } = {}) {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}`, aiNotesEnabled: opts.aiOn ?? true }).returning()
  const mkUser = async (name: string) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role: 'contributor' })
    return u!
  }
  const owner = await mkUser('Owner')
  const peer = await mkUser('Peer')
  const [product] = await testDb.insert(schema.products).values({ name: `Acme Vault ${crypto.randomUUID()}`, demoStatus: 'published' }).returning()
  const [other] = await testDb.insert(schema.products).values({ name: `Acme Other ${crypto.randomUUID()}`, demoStatus: 'published' }).returning()
  const [demo] = await testDb.insert(schema.demos).values({ userId: owner.id, teamId: team!.id, title: 'Hooli, operations' }).returning()
  await testDb.insert(schema.demoProducts).values({ demoId: demo!.id, productId: product!.id, position: 0 })
  if (opts.content ?? true) {
    const doc = async (name: string, productId: string, heading: string, body: string) => {
      const [src] = await testDb.insert(schema.docSources).values({ name, location: 'acme/docs', allProducts: false, enabled: true, pageCount: 1 }).returning()
      await testDb.insert(schema.docSourceProducts).values({ sourceId: src!.id, productId })
      const [page] = await testDb.insert(schema.docPages).values({
        sourceId: src!.id, path: `${name}.md`, url: `https://example.com/${encodeURIComponent(name)}`, title: `${name} guide`, revision: 'r1', bytes: body.length, fetchedAt: new Date(),
      }).returning()
      await testDb.insert(schema.docChunks).values({ pageId: page!.id, sourceId: src!.id, position: 0, heading, body })
    }
    await doc('Vault docs', product!.id, 'Quasar retention', 'Vault keeps every quasar backup for thirty days by default. An admin can raise it to ninety.')
    await doc('Other docs', other!.id, 'Quasar retention', 'The other product keeps quasar backups for seven days.')
    const [answer] = await testDb.insert(schema.demoRescueAnswers).values({
      question: `How long are quasar backups kept? ${crypto.randomUUID()}`, answer: 'Thirty days unless the customer asks for more.', keywords: ['quasar', 'retention'], allProducts: false,
    }).returning()
    await testDb.insert(schema.demoRescueAnswerProducts).values({ answerId: answer!.id, productId: product!.id })
  }
  return { owner, peer, demo: demo! }
}

const ask = (as: string, demoId: string, q: unknown) => call<DemoRunAskResult>(as, 'POST', `/${demoId}/run/ask`, { q })

describe('Ask AI in Rescue Me', () => {
  it('is offered to the owner only, and only when there is something to read', async () => {
    const { owner, peer, demo } = await seed()
    expect((await call<DemoRunView>(owner.id, 'GET', `/${demo.id}/run`)).json.data.ask).toBe(true)
    expect((await call<DemoRunView>(peer.id, 'GET', `/${demo.id}/run`)).json.data.ask).toBe(false)
    expect((await ask(peer.id, demo.id, 'quasar retention')).status).toBe(403)
    const bare = await seed({ content: false })
    expect((await call<DemoRunView>(bare.owner.id, 'GET', `/${bare.demo.id}/run`)).json.data.ask).toBe(false)
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('makes one AI call over the demo\'s own answers and passages, and names what it used', async () => {
    const { owner, demo } = await seed()
    callProvider.mockResolvedValueOnce(ok({ answer: '  Thirty days by default, up to ninety.  ', covered: true, used: [2, 2, 9] }))
    const res = await ask(owner.id, demo.id, 'quasar retention')
    expect(res.status).toBe(200)
    expect(callProvider).toHaveBeenCalledTimes(1)
    expect(res.json.data).toEqual({
      answer: 'Thirty days by default, up to ninety.', covered: true,
      sources: [{ title: 'Quasar retention', url: 'https://example.com/Vault%20docs' }],
    })
    const prompt = callProvider.mock.calls[0]![1]
    expect(prompt.feature).toBe('demo_rescue')
    expect(prompt.user).toContain('Question: quasar retention')
    expect(prompt.user).toContain('Thirty days unless the customer asks for more.')
    expect(prompt.user).toContain('raise it to ninety')
    // A source for a product the demo does not show is never read.
    expect(prompt.user).not.toContain('seven days')
  })

  it('shows no sources when the material did not cover the question', async () => {
    const { owner, demo } = await seed()
    callProvider.mockResolvedValueOnce(ok({ answer: 'The material does not say.', covered: false, used: [1] }))
    expect((await ask(owner.id, demo.id, 'quasar retention')).json.data).toEqual({ answer: 'The material does not say.', covered: false, sources: [] })
  })

  it('spends no AI call on a bad question or when nothing was found', async () => {
    const { owner, demo } = await seed()
    expect((await ask(owner.id, demo.id, '   ')).status).toBe(400)
    expect((await ask(owner.id, demo.id, 42)).status).toBe(400)
    const none = await ask(owner.id, demo.id, 'zebra umbrella')
    expect([none.status, none.json.error]).toEqual([409, 'errors.demos.ask_nothing'])
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('answers a failed read as an error and stays off when the team has AI off', async () => {
    const on = await seed()
    callProvider.mockResolvedValueOnce({ status: 'ok', text: 'not json', inputTokens: 1, outputTokens: 1 })
    expect((await ask(on.owner.id, on.demo.id, 'quasar retention')).json.error).toBe('errors.demo_assessment.failed')
    callProvider.mockReset()
    const off = await seed({ aiOn: false })
    expect((await call<DemoRunView>(off.owner.id, 'GET', `/${off.demo.id}/run`)).json.data.ask).toBe(false)
    expect((await ask(off.owner.id, off.demo.id, 'quasar retention')).json.error).toBe('errors.demo_assessment.team_off')
    expect(callProvider).not.toHaveBeenCalled()
  })
})
