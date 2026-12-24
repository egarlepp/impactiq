// The AI review of a lost deal (v1.618.0) against pglite, with the AI provider
// mocked: what may be read, one saved call per deal, every point cited, and
// points that disappear when their source may no longer be read.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../../services/ai/adapters.js'
import type { ClosedLostAiView, LostReviewPoints } from '../../../shared/closedLostAi.js'
import { eq } from 'drizzle-orm'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
const callProvider = vi.fn<(p: unknown, call: ProviderCall) => Promise<ProviderOutcome>>()
vi.mock('../../services/ai/adapters.js', () => ({ callProvider: (p: unknown, call: ProviderCall) => callProvider(p, call) }))

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function call<T>(as: string, method: string, path: string, body?: unknown) {
  currentUserId = as
  const res = await fetch(`${base}/d/closed-lost-review${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? null : JSON.stringify(body) })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}
beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  const providers = await import('../../services/ai/providers.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  await testDb.insert(schema.aiProviders).values({ kind: 'anthropic', name: 'Claude', model: 'test-model', isActive: true, isDefault: true, inputPricePerMTok: '1', outputPricePerMTok: '1' })
  await providers.saveAiSettings({ enabled: true, monthlyBudgetUsd: null, budgetAlertSentFor: null, disabledFeatures: [] })
  providers.clearAiCache()
  await (await import('../../services/demos/settings.js')).setDemosSettings({ enabled: true })
  const { managerDashRoutes } = await import('./manager.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/d', managerDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

const NONE: Record<string, unknown[]> = { stated: [], concerns: [], open: [] }
const reply = (over: Record<string, unknown[]>): ProviderOutcome => ({ status: 'ok', text: JSON.stringify({ ...NONE, ...over }), inputTokens: 10, outputTokens: 10 })
const prompt = (): string => callProvider.mock.calls.at(-1)![1].user
/** The number the prompt gave the source holding this text. */
const numberOf = (text: string): number => Number(prompt().split('\n\n').find((s) => s.includes(text))!.match(/^\[(\d+)\]/)![1])
const view = (as: string, teamId: string) => call<ClosedLostAiView>(as, 'GET', `/ai?teamId=${teamId}&oppId=006-A`)
const write = (as: string, teamId: string) => call<ClosedLostAiView>(as, 'POST', '/ai', { teamId, oppId: '006-A', language: 'en' })

beforeEach(() => { callProvider.mockReset(); callProvider.mockResolvedValue(reply({})) })

async function seed(opts: { won?: boolean; transcripts?: boolean } = {}) {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}`, aiNotesEnabled: true, transcriptsLeaderAccess: opts.transcripts ?? false }).returning()
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 0 }).returning()
  const user = async (role: 'contributor' | 'leader') => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: 'P' }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
    return u!
  }
  const ann = await user('contributor'); const lee = await user('leader'); const kim = await user('leader')
  const act = async (title: string, over: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const at = new Date('2026-11-03T15:00:00Z')
    const [a] = await testDb.insert(schema.activities).values({
      userId: ann.id, teamId: team!.id, activityTypeId: type!.id, title, status: 'submitted', startDatetime: at, endDatetime: at, effortHours: '1',
      crmWhatId: '006-A', crmWhatType: 'Opportunity', crmWhatName: 'Acme deal', crmIsClosed: true, crmIsWon: opts.won ?? false, ...over,
    }).returning()
    return a!
  }
  const note = async (activityId: string, body: string, isPrivate = false) => (await testDb.insert(schema.activityNotes).values({ activityId, body, isPrivate, createdBy: ann.id }).returning())[0]!
  return { team: team!, ann, lee, kim, act, note }
}

describe('Closed Lost AI review', () => {
  it('reads only what every leader of the team may read', async () => {
    const { team, ann, lee, act, note } = await seed()
    const a = await act('First demo', { descriptionBody: 'Showed the audit module.' })
    await note(a.id, 'They asked for SAML.'); await note(a.id, 'PRIVATE-NOTE', true)
    await act('SECRET-TITLE', { isPrivateMeeting: true, notes: 'SECRET-BODY' })
    await act('Draft', { status: 'draft', notes: 'DRAFT-BODY' })
    const [ai] = await testDb.insert(schema.activityAiNotes).values({ activityId: a.id }).returning()
    await testDb.insert(schema.activityAiNoteItems).values({ aiNoteId: ai!.id, activityId: a.id, section: 'summary', text: 'FROM-THE-CALL', status: 'kept' })
    await testDb.insert(schema.demos).values({
      userId: ann.id, teamId: team.id, activityId: a.id, title: 'Acme', status: 'completed', disposition: 'completed', outcomeSummary: 'Went to a rival.',
      reviewAssessment: { key: 'gap_identified', label: null }, followUps: [{ id: '1', text: 'Send SAML guide', done: false, due: null }, { id: '2', text: 'DONE-ITEM', done: true, due: null }],
    })
    expect((await write(lee.id, team.id)).status).toBe(200)
    for (const s of ['Showed the audit module.', 'They asked for SAML.', 'Went to a rival.', 'gap identified', 'Send SAML guide']) expect(prompt()).toContain(s)
    for (const s of ['PRIVATE-NOTE', 'SECRET-TITLE', 'SECRET-BODY', 'DRAFT-BODY', 'FROM-THE-CALL', 'DONE-ITEM']) expect(prompt()).not.toContain(s)

    const open = await seed({ transcripts: true })
    const b = await open.act('Call')
    const [ai2] = await testDb.insert(schema.activityAiNotes).values({ activityId: b.id }).returning()
    await testDb.insert(schema.activityAiNoteItems).values({ aiNoteId: ai2!.id, activityId: b.id, section: 'summary', text: 'FROM-THE-CALL', status: 'kept' })
    await write(open.lee.id, open.team.id)
    expect(prompt()).toContain('FROM-THE-CALL')
  })

  it('keeps cited points, saves once for every leader, and drops a point whose note turns private', async () => {
    const { team, ann, lee, kim, act, note } = await seed()
    const a = await act('Demo', { notes: 'Price was 40% over budget.' })
    const n = await note(a.id, 'No SAML support.')
    callProvider.mockImplementation(async () => reply({
        stated: [{ text: 'The price was 40% over budget.', sources: [numberOf('40%')] }, { text: 'It was 90% over.', sources: [numberOf('40%')] }, { text: 'Uncited.', sources: [] }],
        concerns: [{ text: 'SAML was missing.', sources: [numberOf('SAML')] }],
    }))
    const res = await write(lee.id, team.id)
    expect((res.json.data.review as LostReviewPoints).stated.map((p) => p.text)).toEqual(['The price was 40% over budget.'])
    expect(res.json.data).toMatchObject({ canWrite: false, review: { concerns: [{ text: 'SAML was missing.', sources: [`note:${n.id}`] }], open: [], outdated: false } })
    expect(res.json.data.sources).toHaveLength(2)

    await write(kim.id, team.id)
    expect(callProvider).toHaveBeenCalledTimes(1)
    expect((await call<{ written: string[] }>(kim.id, 'GET', `/ai-status?teamId=${team.id}`)).json.data).toEqual({ visible: true, written: ['006-A'] })

    await testDb.update(schema.activityNotes).set({ isPrivate: true }).where(eq(schema.activityNotes.id, n.id))
    const after = (await view(lee.id, team.id)).json.data
    expect(after).toMatchObject({ canWrite: true, review: { concerns: [], outdated: true } })
    expect(JSON.stringify(after)).not.toContain('SAML')
    expect((await view(ann.id, team.id)).status).toBe(403)
  })

  it('makes no call for a deal that is not lost, or with nothing written down', async () => {
    const won = await seed({ won: true }); await won.act('Demo', { notes: 'x' })
    expect((await write(won.lee.id, won.team.id)).status).toBe(404)
    const bare = await seed(); await bare.act('Demo')
    expect((await view(bare.lee.id, bare.team.id)).json.data).toMatchObject({ canWrite: false, readable: 0 })
    expect((await write(bare.lee.id, bare.team.id)).json.error).toBe('errors.dashboards.lost_review_nothing')
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('saves nothing when the answer is not a review', async () => {
    const { team, lee, act } = await seed(); await act('Demo', { notes: 'x' })
    callProvider.mockResolvedValue({ status: 'ok', text: 'Sorry', inputTokens: 1, outputTokens: 1 })
    expect((await write(lee.id, team.id)).json.error).toBe('errors.dashboards.lost_review_failed')
    expect((await view(lee.id, team.id)).json.data.review).toBeNull()
  })
})
