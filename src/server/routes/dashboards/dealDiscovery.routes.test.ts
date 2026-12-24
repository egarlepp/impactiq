// The Deal Discovery Check (v1.619.0) against pglite, with the AI provider
// mocked: who may use it, what is read, each call read once, and results that
// disappear with the right to read their call.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import type { TestDb } from '../../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../../services/ai/adapters.js'
import type { DealDiscoveryView, DiscoveryItem } from '../../../shared/dealDiscovery.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
const callProvider = vi.fn<(p: unknown, call: ProviderCall) => Promise<ProviderOutcome>>()
vi.mock('../../services/ai/adapters.js', () => ({ callProvider: (p: unknown, call: ProviderCall) => callProvider(p, call) }))
const gongRequest = vi.fn(async () => ({ status: 404, body: {} }))
vi.mock('../../services/gong/client.js', async () => ({
  ...(await vi.importActual<typeof import('../../services/gong/client.js')>('../../services/gong/client.js')), gongRequest,
}))
vi.mock('../../services/transcripts/provider.js', async () => ({
  ...(await vi.importActual<typeof import('../../services/transcripts/provider.js')>('../../services/transcripts/provider.js')),
  isTranscriptProviderConfigured: async () => true,
}))

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''
let nextCall = 1000

async function call(as: string, method: string, teamId: string) {
  currentUserId = as
  const res = await fetch(`${base}/d/deal-discovery${method === 'GET' ? `?teamId=${teamId}&oppId=006-A` : ''}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? null : JSON.stringify({ teamId, oppId: '006-A', language: 'en' }),
  })
  return { status: res.status, json: await res.json() as { data: DealDiscoveryView; error: string | null } }
}
beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  const providers = await import('../../services/ai/providers.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  await testDb.insert(schema.aiProviders).values({ kind: 'anthropic', name: 'Claude', model: 'test-model', isActive: true, isDefault: true, inputPricePerMTok: '1', outputPricePerMTok: '1' })
  await providers.saveAiSettings({ enabled: true, monthlyBudgetUsd: null, budgetAlertSentFor: null, disabledFeatures: [] })
  providers.clearAiCache()
  await testDb.insert(schema.rolePermissions).values({ role: 'leader', pageKey: 'activities.transcripts', hasAccess: true })
    .onConflictDoUpdate({ target: [schema.rolePermissions.role, schema.rolePermissions.pageKey], set: { hasAccess: true } })
  await (await import('../../services/demos/settings.js')).setDemosSettings({ enabled: true })
  await testDb.delete(schema.demoOpenQuestions)
  const { dealDiscoveryRoutes } = await import('./dealDiscovery.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/d', dealDiscoveryRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

const reply = (found: unknown[]): ProviderOutcome => ({ status: 'ok', text: JSON.stringify({ found }), inputTokens: 10, outputTokens: 10 })
/** The number the prompt gave a checklist line. */
const numberOf = (c: ProviderCall, text: string): number => Number(c.system!.split('\n').find((l) => l.includes(text))!.match(/^(\d+)\./)![1])
const item = (v: DealDiscoveryView, key: string): DiscoveryItem => v.items.find((i) => i.key.startsWith(key))!

beforeEach(() => { callProvider.mockReset(); callProvider.mockResolvedValue(reply([])); gongRequest.mockClear() })

async function seed(opts: { switchOn?: boolean } = {}) {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}`, aiNotesEnabled: true, transcriptsLeaderAccess: opts.switchOn ?? true }).returning()
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Call', sortOrder: 0 }).returning()
  const user = async (role: 'contributor' | 'leader') => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: 'P' }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
    return u!
  }
  const ann = await user('contributor'); const lee = await user('leader')
  /** A meeting on the deal; with `text`, a linked call that says it one minute in. '' links a call with no transcript. */
  const meeting = async (title: string, text: string | null, over: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const at = new Date(Date.UTC(2026, 9, 1) + nextCall * 60_000)
    const [a] = await testDb.insert(schema.activities).values({
      userId: ann.id, teamId: team!.id, activityTypeId: type!.id, title, status: 'submitted', startDatetime: at, endDatetime: at, effortHours: '1',
      crmWhatId: '006-A', crmWhatType: 'Opportunity', notes: 'WRITTEN-NOTE', ...over,
    }).returning()
    const callId = String(nextCall++)
    if (text !== null) {
      await testDb.insert(schema.gongCalls).values({ id: callId, title, startedAt: at })
      await testDb.insert(schema.activityGongCalls).values({ activityId: a!.id, gongCallId: callId, linkMethod: 'manual' })
      if (text) await testDb.insert(schema.gongTranscriptCache).values({ gongCallId: callId, monologues: [{ speakerId: '1', topic: null, sentences: [{ start: 60_000, text }] }] })
    }
    return { id: a!.id, callId }
  }
  return { team: team!, ann, lee, meeting }
}

describe('Deal Discovery Check', () => {
  it('is for leaders who may read the transcripts', async () => {
    const off = await seed({ switchOn: false }); await off.meeting('First', 'Hello.')
    expect((await call(off.ann.id, 'GET', off.team.id)).status).toBe(403)
    expect((await call(off.lee.id, 'GET', off.team.id)).json.data).toMatchObject({ visible: true, blockedReason: 'transcripts_off', calls: [], items: [] })
    expect((await call(off.lee.id, 'POST', off.team.id)).status).toBe(403)
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('reads the deal\'s submitted, non-private calls and never written notes', async () => {
    const { team, lee, meeting } = await seed()
    await meeting('One', 'WE-USE-SPREADSHEETS'); await meeting('No call', null)
    await meeting('Secret', 'PRIVATE-CALL', { isPrivateMeeting: true }); await meeting('Draft', 'DRAFT-CALL', { status: 'draft' })
    await meeting('Elsewhere', 'OTHER-DEAL', { crmWhatId: '006-B' })
    const res = (await call(lee.id, 'POST', team.id)).json.data
    expect(callProvider).toHaveBeenCalledTimes(1)
    const sent = callProvider.mock.calls[0]![1]
    expect(sent.user).toContain('WE-USE-SPREADSHEETS')
    expect(JSON.stringify(sent)).not.toMatch(/PRIVATE-CALL|DRAFT-CALL|OTHER-DEAL|WRITTEN-NOTE/)
    expect(res).toMatchObject({ meetings: 2, meetingsWithCall: 1 })
    expect(res.items).toHaveLength(8)
    expect(res.items.every((i) => i.status === 'missing')).toBe(true)
  })

  it('keeps finds that point at a real line, and puts the calls together', async () => {
    const { team, lee, meeting } = await seed()
    const first = await meeting('First', 'Our budget is 40 thousand.')
    const second = await meeting('Second', 'Dana signs it off.')
    callProvider.mockImplementation(async (_p, c) => {
      const budget = numberOf(c, 'approves the money'); const metrics = numberOf(c, 'numbers or business results'); const rival = numberOf(c, 'other vendors')
      return c.user.includes('40 thousand')
        ? reply([
          { item: budget, at: '01:00', answered: false, learned: 'They would check who signs.' },
          { item: metrics, at: '[C1 01:00]', answered: true, learned: 'They want 90 percent less work.' },
          { item: rival, at: '07:77', answered: true, learned: 'No such line.' }, { item: 99, at: '01:00', answered: true, learned: 'No such item.' },
        ])
        : reply([{ item: budget, at: '01:00', answered: true, learned: 'Dana approves it.' }])
    })
    const v = (await call(lee.id, 'POST', team.id)).json.data
    expect(item(v, 'topic:economic_buyer')).toMatchObject({ status: 'answered', finds: [{ callId: second.callId, text: 'Dana approves it.' }, { callId: first.callId, answered: false }] })
    // A figure nobody said costs the sentence, not the find.
    expect(item(v, 'topic:metrics')).toMatchObject({ status: 'answered', finds: [{ text: '', startMs: 60_000 }] })
    expect(item(v, 'topic:competition').status).toBe('missing')

    // Hiding the meeting takes what its call said away.
    await testDb.update(schema.activities).set({ isPrivateMeeting: true }).where(eq(schema.activities.id, second.id))
    const after = (await call(lee.id, 'GET', team.id)).json.data
    expect(item(after, 'topic:economic_buyer').status).toBe('unanswered')
    expect(JSON.stringify(after)).not.toContain('Dana')
  })

  it('reads each call once, a few per request, and a new question alone', async () => {
    const { team, lee, meeting } = await seed()
    for (const n of [1, 2, 3, 4]) await meeting(`M${n}`, `Line ${n}`)
    await meeting('Unrecorded', '', { })
    expect((await call(lee.id, 'POST', team.id)).json.data.calls.filter((c) => c.state === 'waiting')).toHaveLength(2)
    const done = (await call(lee.id, 'POST', team.id)).json.data
    expect(done.calls.map((c) => c.state).sort()).toEqual(['none', 'read', 'read', 'read', 'read'])
    expect(callProvider).toHaveBeenCalledTimes(4)
    await call(lee.id, 'POST', team.id)
    expect(callProvider).toHaveBeenCalledTimes(4)

    const [approved] = await testDb.insert(schema.demoOpenQuestions).values([{ question: 'NEW-QUESTION' }]).returning()
    await testDb.insert(schema.demoOpenQuestions).values({ question: 'UNAPPROVED', approvedAt: null })
    await call(lee.id, 'POST', team.id)
    const sent = callProvider.mock.calls.at(-1)![1].system!
    expect(sent).toContain('1. NEW-QUESTION')
    expect(sent).not.toMatch(/UNAPPROVED|approves the money/)
    await testDb.delete(schema.demoOpenQuestions).where(eq(schema.demoOpenQuestions.id, approved!.id))
  })

  it('keeps what worked when another call fails, and says so when none did', async () => {
    const { team, lee, meeting } = await seed()
    await meeting('Good', 'GOOD'); await meeting('Bad', 'BAD')
    callProvider.mockImplementation(async (_p, c) => c.user.includes('BAD') ? { status: 'ok', text: 'Sorry', inputTokens: 1, outputTokens: 1 } : reply([]))
    const v = await call(lee.id, 'POST', team.id)
    expect(v.json.data.calls.map((c) => [c.title, c.state])).toEqual([['Bad', 'waiting'], ['Good', 'read']])
    expect((await call(lee.id, 'POST', team.id)).json.error).toBe('errors.dashboards.deal_discovery_failed')
  })
})
