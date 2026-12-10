// The prep brief (v1.513.0) against pglite, with the AI provider mocked: owner
// only, one AI call per click, kept on the demo, written only from what the
// owner may already read, and the team's AI switch is respected.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import type { TestDb } from '../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../services/ai/adapters.js'
import type { DemoBrief, DemoBriefView } from '../../shared/demoBrief.js'
import type { DemoDetail } from '../../shared/demoRecord.js'
import { DEMO_TEAM_SLUG } from '../services/demo/ids.js'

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
const BRIEF = { summary: 'They route requests by email.', focus: ['Lead with intake.'], watch: [], questions: ['Who owns a request today?'] }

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

async function seed(opts: { aiOn?: boolean; products?: boolean; isDemo?: boolean } = {}) {
  const [team] = await testDb.insert(schema.teams).values({
    name: 'T', slug: opts.isDemo ? DEMO_TEAM_SLUG : `t-${crypto.randomUUID()}`, aiNotesEnabled: opts.aiOn ?? true,
  }).returning()
  const mkUser = async (name: string) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role: 'contributor' })
    return u!
  }
  const owner = await mkUser('Owner')
  const peer = await mkUser('Peer')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const opp = `opp-${crypto.randomUUID()}`
  const mkActivity = async (userId: string, title: string, daysAgo: number, extra: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const start = new Date(Date.now() - daysAgo * 86_400_000)
    const [a] = await testDb.insert(schema.activities).values({
      userId, teamId: team!.id, title, activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: '1',
      crmWhatId: opp, crmWhatType: 'Opportunity', crmWhatName: 'Hooli Expansion', crmAccountName: 'Hooli', salesStage: 'Technical Validation',
      ...extra,
    }).returning()
    return a!
  }
  const linked = await mkActivity(owner.id, 'Hooli demo', -2, { status: 'draft' })
  const earlier = await mkActivity(owner.id, 'Hooli discovery call', 10)
  await mkActivity(peer.id, 'Board prep (private)', 6, { isPrivateMeeting: true })
  await mkActivity(peer.id, 'Peer draft never shared', 4, { status: 'draft' })

  const [demo] = await testDb.insert(schema.demos).values({
    userId: owner.id, teamId: team!.id, activityId: linked.id, title: 'Hooli, operations', meetingMinutes: 45,
    roles: ['Operations Manager'], customerPeople: [{ name: 'Morgan Hale', role: 'Operations Manager' }],
    painLabel: 'No clear owner for requests', expectedOutcomes: ['evaluation'], notes: 'Keep it on intake.',
  }).returning()
  if (opts.products ?? true) {
    const [product] = await testDb.insert(schema.products).values({ name: `Acme Core ${crypto.randomUUID()}`, tagline: 'One place for requests', demoStatus: 'published' }).returning()
    await testDb.insert(schema.demoProducts).values({ demoId: demo!.id, productId: product!.id, position: 0 })
    await testDb.insert(schema.demoSteps).values({ productId: product!.id, position: 0, title: 'Request intake walk-through', durationMinutes: 8 })
    await testDb.insert(schema.demoDiscoveryQuestions).values({ productId: product!.id, position: 0, question: 'How do requests reach you today?' })
  }
  // An earlier demo of the owner's on the same Opportunity, already reviewed.
  await testDb.insert(schema.demos).values({
    userId: owner.id, teamId: team!.id, activityId: earlier.id, title: 'Earlier', status: 'completed',
    disposition: 'completed', outcomeSummary: 'Audit reports resonated.',
    reviewAssessment: { choiceId: null, key: 'strong_fit', label: null, icon: null, iconColor: null, category: 'fit' },
    reviewNextStep: { choiceId: null, key: null, label: 'A deeper session on intake', icon: null, iconColor: null, category: null },
  })
  // The owner's notes: a shared one and a private one are theirs to use; a note by someone else is not.
  const note = async (createdBy: string, body: string, isPrivate = false) => {
    const [n] = await testDb.insert(schema.activityNotes).values({ activityId: earlier.id, body, createdBy, isPrivate }).returning()
    return n!
  }
  const notes = [await note(owner.id, 'They want fewer handoffs.'), await note(owner.id, 'Budget is tight this year.', true), await note(peer.id, 'A note by the peer.')]
  await testDb.insert(schema.demoNotes).values(notes.map((n, position) => ({ demoId: demo!.id, noteId: n.id, position })))
  return { owner, peer, demo: demo! }
}

const view = (as: string, demoId: string) => call<DemoBriefView>(as, 'GET', `/${demoId}/brief`)
const write = (as: string, demoId: string, body: unknown = { language: 'en' }) => call<DemoBrief>(as, 'POST', `/${demoId}/brief`, body)

describe('the prep brief', () => {
  it('belongs to the owner: a teammate who can read the demo gets nothing', async () => {
    const { owner, peer, demo } = await seed()
    expect((await view(owner.id, demo.id)).json.data).toEqual({ visible: true, canWrite: true, blockedReason: null, brief: null })
    callProvider.mockResolvedValueOnce(ok(BRIEF))
    expect((await write(owner.id, demo.id)).status).toBe(200)
    expect((await view(peer.id, demo.id)).json.data).toEqual({ visible: false, canWrite: false, blockedReason: 'not_owner', brief: null })
    expect((await write(peer.id, demo.id)).status).toBe(403)
    // The demo itself never carries the brief.
    const detail = (await call<DemoDetail>(peer.id, 'GET', `/${demo.id}`)).json.data
    expect(JSON.stringify(detail)).not.toContain('They route requests by email.')
    expect(callProvider).toHaveBeenCalledTimes(1)
  })

  it('writes the brief with one AI call from what ImpactIQ holds, and keeps it', async () => {
    const { owner, demo } = await seed()
    // The persona on the call has a profile (v1.540.0), which the brief reads.
    await testDb.insert(schema.demoRoles).values({ label: 'Operations Manager', groupLabel: 'Business', goals: 'Know who owns each request', context: 'Runs the intake team', frustrations: 'Chasing status updates' })
    callProvider.mockResolvedValueOnce(ok(BRIEF))
    const res = await write(owner.id, demo.id, { language: 'de' })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject(BRIEF)
    expect(callProvider).toHaveBeenCalledTimes(1)
    const prompt = callProvider.mock.calls[0]![1]
    expect(prompt.feature).toBe('demo_brief')
    expect(prompt.system).toContain('Write in German.')
    for (const part of [
      'Demo: Hooli, operations', 'Meeting length: 45 minutes', 'Account: Hooli', 'Opportunity: Hooli Expansion', 'Sales stage: Technical Validation',
      'No clear owner for requests', 'Operations Manager: Morgan Hale', 'evaluation', 'One place for requests', 'Request intake walk-through (8 min)',
      'Keep it on intake.', 'Hooli discovery call', 'completed, strong fit', 'Audit reports resonated.', 'A deeper session on intake',
      'They want fewer handoffs.', 'Budget is tight this year.', 'How do requests reach you today?',
      'Goals: Know who owns each request', 'Context: Runs the intake team', 'Frustrations: Chasing status updates',
    ]) expect(prompt.user).toContain(part)
    // A private meeting's subject, a teammate's draft and a teammate's note are never read.
    expect(prompt.user).not.toContain('Board prep')
    expect(prompt.user).not.toContain('Peer draft never shared')
    expect(prompt.user).not.toContain('A note by the peer.')

    // Reading it again spends nothing, and the demo's own updatedAt did not move.
    const again = (await view(owner.id, demo.id)).json.data
    expect(again.brief).toMatchObject(BRIEF)
    expect(again.brief?.writtenAt).toBe(res.json.data.writtenAt)
    expect(callProvider).toHaveBeenCalledTimes(1)
    const [row] = await testDb.select().from(schema.demos).where(eq(schema.demos.id, demo.id))
    expect(row!.updatedAt.getTime()).toBe(demo.updatedAt.getTime())
  })

  it('says when the planned steps are no longer the ones the brief was written from, without an AI call (v1.585.0)', async () => {
    const { owner, demo } = await seed()
    callProvider.mockResolvedValueOnce(ok(BRIEF))
    expect((await write(owner.id, demo.id)).json.data.planChanged).toBe(false)
    expect((await view(owner.id, demo.id)).json.data.brief?.planChanged).toBe(false)

    // A step kept for All products joins every plan, this demo's too.
    const [useCase] = await testDb.insert(schema.demoUseCases).values({ productId: null, position: 0, title: 'Agree the goal' }).returning()
    const [step] = await testDb.insert(schema.demoSteps).values({ productId: null, useCaseId: useCase!.id, position: 0, title: 'Confirm the goal', durationMinutes: 3 }).returning()
    try {
      expect((await view(owner.id, demo.id)).json.data.brief?.planChanged).toBe(true)
    } finally {
      await testDb.delete(schema.demoSteps).where(eq(schema.demoSteps.id, step!.id))
      await testDb.delete(schema.demoUseCases).where(eq(schema.demoUseCases.id, useCase!.id))
    }
    // Back to the plan it was written from; a brief that kept no steps is never flagged.
    expect((await view(owner.id, demo.id)).json.data.brief?.planChanged).toBe(false)
    await testDb.update(schema.demos).set({ prepBrief: { ...BRIEF } }).where(eq(schema.demos.id, demo.id))
    await testDb.insert(schema.demoSteps).values({ productId: (await testDb.select().from(schema.demoProducts).where(eq(schema.demoProducts.demoId, demo.id)))[0]!.productId, position: 1, title: 'Another step', durationMinutes: 2 })
    expect((await view(owner.id, demo.id)).json.data.brief?.planChanged).toBe(false)
    expect(callProvider).toHaveBeenCalledTimes(1)
  })

  it('spends no AI call on a demo with no products, a closed demo or a bad request', async () => {
    const bare = await seed({ products: false })
    expect((await view(bare.owner.id, bare.demo.id)).json.data.blockedReason).toBe('no_products')
    const none = await write(bare.owner.id, bare.demo.id)
    expect([none.status, none.json.error]).toEqual([409, 'errors.demos.brief_no_products'])

    const { owner, demo } = await seed()
    expect((await write(owner.id, demo.id, { language: 'xx' })).status).toBe(400)
    callProvider.mockResolvedValueOnce(ok(BRIEF))
    await write(owner.id, demo.id)
    callProvider.mockReset()
    await testDb.update(schema.demos).set({ status: 'completed' }).where(eq(schema.demos.id, demo.id))
    const closed = (await view(owner.id, demo.id)).json.data
    expect([closed.canWrite, closed.blockedReason]).toEqual([false, 'closed'])
    // The brief written before stays readable.
    expect(closed.brief).toMatchObject(BRIEF)
    expect((await write(owner.id, demo.id)).json.error).toBe('errors.demos.brief_closed')
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('answers a failed read as an error and keeps the brief before', async () => {
    const { owner, demo } = await seed()
    callProvider.mockResolvedValueOnce(ok(BRIEF))
    await write(owner.id, demo.id)
    callProvider.mockResolvedValueOnce({ status: 'ok', text: 'not json', inputTokens: 1, outputTokens: 1 })
    expect((await write(owner.id, demo.id)).json.error).toBe('errors.demo_assessment.failed')
    expect((await view(owner.id, demo.id)).json.data.brief).toMatchObject(BRIEF)
  })

  it('stays off when the team has AI off and for the Demo Data team', async () => {
    const off = await seed({ aiOn: false })
    expect((await view(off.owner.id, off.demo.id)).json.data.blockedReason).toBe('team_off')
    expect((await write(off.owner.id, off.demo.id)).json.error).toBe('errors.demo_assessment.team_off')
    const sample = await seed({ isDemo: true })
    expect((await view(sample.owner.id, sample.demo.id)).json.data.blockedReason).toBe('demo_data')
    expect((await write(sample.owner.id, sample.demo.id)).json.error).toBe('errors.demo_assessment.demo_data')
    expect(callProvider).not.toHaveBeenCalled()
  })
})
