// Draft With AI on the activity form (v1.616.0) against pglite, with the AI
// provider mocked: owner only, one call per click, and never a private note
// or a private meeting's title in the prompt, because the description goes to
// the CRM.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../services/ai/adapters.js'
import type { DraftDescriptionResult, DraftDescriptionStatus } from '../../shared/draftDescription.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
const callProvider = vi.fn<(p: unknown, call: ProviderCall) => Promise<ProviderOutcome>>()
vi.mock('../services/ai/adapters.js', () => ({ callProvider: (p: unknown, call: ProviderCall) => callProvider(p, call) }))
vi.mock('../middleware/auth.js', () => ({ requireAuth: (_q: unknown, _s: unknown, next: () => void) => next() }))
vi.mock('../middleware/rate-limit.js', () => ({ rateLimit: () => (_q: unknown, _s: unknown, next: () => void) => next() }))

let schema: typeof import('../../../drizzle/schema.js')
let providers: typeof import('../services/ai/providers.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function call<T>(as: string, method: string, query = '', body?: unknown) {
  currentUserId = as
  const res = await fetch(`${base}/api/ai/draft-description${query}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}
const draft = (as: string, body: unknown) => call<DraftDescriptionResult>(as, 'POST', '', body)
const answer = (text: string): ProviderOutcome => ({ status: 'ok', text, inputTokens: 1000, outputTokens: 1000 })
const settings = (disabledFeatures: ('activity_description')[] = []) => providers.saveAiSettings({ enabled: true, monthlyBudgetUsd: null, budgetAlertSentFor: null, disabledFeatures })

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  providers = await import('../services/ai/providers.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  await testDb.insert(schema.aiProviders).values({
    kind: 'anthropic', name: 'Claude', model: 'test-model', isActive: true, isDefault: true, inputPricePerMTok: '1', outputPricePerMTok: '1',
  })
  const { aiRouter } = await import('./ai.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/ai', aiRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

beforeEach(async () => {
  callProvider.mockReset()
  callProvider.mockResolvedValue(answer('Covered the rollout plan.'))
  await settings()
  providers.clearAiCache()
})

async function seed(opts: { aiOn?: boolean; limit?: string; privateMeeting?: boolean } = {}) {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}`, aiNotesEnabled: opts.aiOn ?? true, aiNotesMonthlyLimitUsd: opts.limit ?? null }).returning()
  const mkUser = async () => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: 'P' }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role: 'contributor' })
    return u!
  }
  const owner = await mkUser()
  const peer = await mkUser()
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Discovery', sortOrder: 1 }).returning()
  const [act] = await testDb.insert(schema.activities).values({
    userId: owner.id, teamId: team!.id, title: 'Hooli storage call', activityTypeId: type!.id, status: 'submitted',
    startDatetime: new Date(), endDatetime: new Date(), effortHours: '1', isPrivateMeeting: opts.privateMeeting ?? false,
  }).returning()
  const note = (body: string, isPrivate = false, by = owner.id) => testDb.insert(schema.activityNotes).values({ activityId: act!.id, createdBy: by, body, isPrivate })
  const aiNote = async (usedPrivateNotes: boolean) => {
    const [n] = await testDb.insert(schema.activityAiNotes).values({ activityId: act!.id, usedPrivateNotes }).returning()
    await testDb.insert(schema.activityAiNoteItems).values([
      { aiNoteId: n!.id, activityId: act!.id, section: 'summary', text: 'Kept item about backups', status: 'kept' },
      { aiNoteId: n!.id, activityId: act!.id, section: 'summary', text: 'Unreviewed item', status: 'to_review' },
    ])
  }
  return { team: team!, owner, peer, type: type!, act: act!, note, aiNote }
}

describe('Draft With AI', () => {
  it('drafts from the owner\'s open notes and kept AI Note items in one call', async () => {
    const s = await seed()
    await s.note('They want a rollout plan by May.')
    await s.note('SECRET budget worry', true)
    await s.note('Peer remark', false, s.peer.id)
    await s.aiNote(false)
    callProvider.mockResolvedValue(answer('```\nCovered the rollout plan.\n```'))
    const res = await draft(s.owner.id, { activityId: s.act.id })
    expect(res.status).toBe(200)
    expect(res.json.data).toEqual({ text: 'Covered the rollout plan.', sources: { notes: 1, aiNotes: 1, privateSkipped: 1 }, truncated: false })
    expect(callProvider).toHaveBeenCalledTimes(1)
    const prompt = callProvider.mock.calls[0]![1].user
    expect(prompt).toContain('rollout plan by May')
    expect(prompt).toContain('Kept item about backups')
    expect(prompt).toContain('Hooli storage call')
    expect(prompt).toContain('Discovery')
    for (const hidden of ['SECRET', 'Peer remark', 'Unreviewed']) expect(prompt).not.toContain(hidden)
  })

  it('leaves out an AI Note that read a private note, and says so when nothing else is left', async () => {
    const s = await seed()
    await s.note('SECRET', true)
    await s.aiNote(true)
    const res = await draft(s.owner.id, { activityId: s.act.id })
    expect(res).toMatchObject({ status: 409, json: { error: 'errors.draft_description.only_private' } })
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('never sends a private meeting\'s title', async () => {
    const s = await seed({ privateMeeting: true })
    await s.note('Agreed on scope.')
    await draft(s.owner.id, { activityId: s.act.id })
    expect(callProvider.mock.calls[0]![1].user).not.toContain('Hooli')
  })

  it('makes no call with nothing to read', async () => {
    const s = await seed()
    expect((await draft(s.owner.id, { activityId: s.act.id })).json.error).toBe('errors.draft_description.nothing_to_read')
    expect((await draft(s.owner.id, { teamId: s.team.id, notes: '  ' })).json.error).toBe('errors.draft_description.nothing_to_read')
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('drafts for an unsaved activity from the typed notes, for the caller\'s own team only', async () => {
    const s = await seed()
    const other = await seed()
    const body = { notes: 'Walked through pricing.', title: 'Pricing call', activityTypeId: s.type.id }
    expect((await draft(s.owner.id, { teamId: s.team.id, ...body })).status).toBe(200)
    expect(callProvider.mock.calls[0]![1].user).toContain('Walked through pricing.')
    expect((await draft(s.owner.id, { teamId: other.team.id, ...body })).status).toBe(404)
    expect(callProvider).toHaveBeenCalledTimes(1)
  })

  it('is the owner\'s only', async () => {
    const s = await seed()
    await s.note('Something')
    expect((await call<DraftDescriptionStatus>(s.peer.id, 'GET', `?activityId=${s.act.id}`)).json.data.visible).toBe(false)
    expect((await draft(s.peer.id, { activityId: s.act.id })).status).toBe(404)
    expect((await call<DraftDescriptionStatus>(s.owner.id, 'GET', `?activityId=${s.act.id}`)).json.data).toEqual({ visible: true, blockedReason: null })
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('follows the team switch, the feature switch and the team limit', async () => {
    const off = await seed({ aiOn: false })
    expect((await call<DraftDescriptionStatus>(off.owner.id, 'GET', `?teamId=${off.team.id}`)).json.data.visible).toBe(false)
    expect((await draft(off.owner.id, { teamId: off.team.id, notes: 'x' })).status).toBe(503)
    const capped = await seed({ limit: '0.01' })
    callProvider.mockResolvedValue({ status: 'ok', text: 'Draft.', inputTokens: 20_000, outputTokens: 0 })
    expect((await draft(capped.owner.id, { teamId: capped.team.id, notes: 'x' })).status).toBe(200)
    expect((await call<DraftDescriptionStatus>(capped.owner.id, 'GET', `?teamId=${capped.team.id}`)).json.data.blockedReason).toBe('team_over_budget')
    expect((await draft(capped.owner.id, { teamId: capped.team.id, notes: 'x' })).json.error).toBe('errors.demo_assessment.team_over_budget')
    await settings(['activity_description'])
    providers.clearAiCache()
    const s = await seed()
    expect((await draft(s.owner.id, { teamId: s.team.id, notes: 'x' })).json.error).toBe('errors.team_ai.unavailable')
    expect(callProvider).toHaveBeenCalledTimes(1)
  })
})
