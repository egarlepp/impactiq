// The demo AI assessment (v1.497.0) against pglite, with the AI provider
// mocked: the presenter runs it on a pasted transcript and reads coaching
// without levels or scores, leaders read both and add an overall score, a
// teammate reads nothing, and the transcript is not stored.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import { and, eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../services/ai/adapters.js'
import type { DemoAssessmentView } from '../../shared/demoAssessment.js'
import { HIDDEN_COACHING_PATTERNS, type CoachingPatterns } from '../../shared/skillGaps.js'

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

async function call<T = DemoAssessmentView>(as: string, method: string, path: string, body?: unknown) {
  currentUserId = as
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

const ok = (payload: unknown): ProviderOutcome => ({ status: 'ok', text: JSON.stringify(payload), inputTokens: 100, outputTokens: 100 })
const answer = (k1: number | null, k2: number | null) => ok({
  summary: 'You opened on their restore problem and showed one restore end to end.',
  strengths: [{ text: 'You tied the first step to the pain they named.', quote: 'restores take us a day' }],
  improvements: [{ text: 'Ask who signs off before showing pricing.', quote: null }],
  missed: ['The security lead asked about audit logs and it was not picked up.'],
  criteria: [
    { criterion: 'A1.K1', level: k1, rationale: 'The first step was the restore they asked about.', coaching: 'Name the pain back to them before you start.', quotes: ['restores take us a day', 'restores take us a day'] },
    { criterion: 'A1.K2', level: k2, rationale: null, coaching: 'Close with a dated next step.', quotes: [] },
  ],
})
const TRANSCRIPT = ['Dana Lee: Thanks for joining. You said restores take us a day, so I will start there.', 'Sam Roe: Yes, and we need audit logs for every restore.'].join('\n').repeat(3)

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

async function seed(opts: { aiOn?: boolean; assign?: boolean } = {}) {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}`, aiNotesEnabled: opts.aiOn ?? true }).returning()
  const mkUser = async (name: string, role: 'contributor' | 'leader') => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
    return u!
  }
  const owner = await mkUser('Owner', 'contributor')
  const peer = await mkUser('Peer', 'contributor')
  const leader = await mkUser('Lee Leader', 'leader')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1, isDemoType: true }).returning()
  const [assessment] = await testDb.insert(schema.aiAssessments).values({ teamId: team!.id, name: 'Demo Effectiveness' }).returning()
  await testDb.insert(schema.aiAssessmentTeams).values({ assessmentId: assessment!.id, teamId: team!.id })
  await testDb.insert(schema.aiAssessmentCriteria).values([
    { assessmentId: assessment!.id, name: 'Tied to the pain', lookFor: 'Steps that answer what they asked for', weight: 25, anchors: { '1': 'Generic tour', '5': 'Every step answers a stated need' }, sortOrder: 0 },
    { assessmentId: assessment!.id, name: 'Next step agreed', weight: 10, sortOrder: 1 },
  ])
  if (opts.assign ?? true) {
    await testDb.insert(schema.aiAssessmentAssignments).values({ teamId: team!.id, activityTypeId: type!.id, subtypeId: null, assessmentId: assessment!.id })
  }
  const [demo] = await testDb.insert(schema.demos).values({
    userId: owner.id, teamId: team!.id, title: 'Hooli, operations', painLabel: 'Slow restores', roles: ['CISO'], expectedOutcomes: ['deep_dive'],
  }).returning()
  return { team: team!, owner, peer, leader, demo: demo! }
}

/** The presenter attaches the call transcript to the demo (v1.583.0) before running Coaching. */
async function keep(ownerId: string, demoId: string, text: string, fileName: string | null = null) {
  return call(ownerId, 'PUT', `/${demoId}/transcript`, fileName ? { kind: 'upload', fileName, text } : { kind: 'paste', text })
}

describe('the demo AI assessment', () => {
  it('is read by the presenter and their leaders, never by a teammate', async () => {
    const { owner, peer, leader, demo } = await seed()
    expect((await call(owner.id, 'GET', `/${demo.id}/assessment`)).json.data).toMatchObject({
      visible: true, isOwner: true, seesScores: false, canRun: true, blockedReason: null, assigned: [{ name: 'Demo Effectiveness' }], hasTranscript: false, result: null, leader: null,
    })
    expect((await call(leader.id, 'GET', `/${demo.id}/assessment`)).json.data).toMatchObject({ visible: true, isOwner: false, seesScores: true, canRun: false, blockedReason: 'not_owner' })
    expect((await call(peer.id, 'GET', `/${demo.id}/assessment`)).json.data).toMatchObject({ visible: false, result: null, assigned: [] })
    // Only the presenter runs it.
    expect((await call(leader.id, 'POST', `/${demo.id}/assessment/run`, {})).status).toBe(403)
    expect((await call(peer.id, 'POST', `/${demo.id}/assessment/run`, {})).status).toBe(403)
    // Nothing is attached yet, so there is nothing to read.
    expect((await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})).json.error).toBe('errors.demo_assessment.no_transcript')
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('gives the presenter coaching without levels or scores, and leaders both', async () => {
    const { owner, peer, leader, demo } = await seed()
    callProvider.mockResolvedValueOnce(answer(4, null))
    await keep(owner.id, demo.id, TRANSCRIPT, 'hooli.vtt')
    const run = await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})
    expect(run.status).toBe(200)
    expect(callProvider).toHaveBeenCalledTimes(1)
    const prompt = callProvider.mock.calls[0]![1]
    expect(prompt.user).toContain('Demo: Hooli, operations')
    expect(prompt.user).toContain('Customer pain the demo was planned around: Slow restores')
    expect(prompt.user).toContain('A1.K1: Tied to the pain')
    expect(prompt.user).toContain('restores take us a day')

    const mine = run.json.data
    expect(mine.result).toMatchObject({ source: 'upload', sourceName: 'hooli.vtt', truncated: false, runByName: 'Owner' })
    expect(mine.result!.analysis).toMatchObject({
      strengths: [{ quote: 'restores take us a day' }],
      missed: [{ text: 'The security lead asked about audit logs and it was not picked up.', quote: null }],
    })
    const [k1, k2] = mine.result!.rubrics[0]!.criteria
    expect(k1).toEqual({ name: 'Tied to the pain', observed: true, rationale: 'The first step was the restore they asked about.', coaching: 'Name the pain back to them before you start.', quotes: ['restores take us a day'] })
    expect(k2).toMatchObject({ observed: false, coaching: 'Close with a dated next step.' })
    expect(mine.result!.rubrics[0]!.scores).toBeUndefined()
    expect(mine.leader).toBeNull()
    expect(JSON.stringify(mine)).not.toMatch(/"level"|"zeroed"|"weight"/)

    const theirs = (await call(leader.id, 'GET', `/${demo.id}/assessment`)).json.data
    // 25×4 of 35×5 = 57 with the not-observed criterion as zero; 100 of 125 = 80 observed only.
    expect(theirs.result!.rubrics[0]!.scores).toEqual({ zeroed: 57, observed: 80, notObservedCount: 1, criteriaCount: 2 })
    expect(theirs.result!.rubrics[0]!.criteria.map((c) => [c.level, c.weight])).toEqual([[4, 25], [null, 10]])
    expect(theirs.leader).toEqual({ score: null, note: '', byName: null, at: null })
    expect((await call(peer.id, 'GET', `/${demo.id}/assessment`)).json.data.result).toBeNull()

    // The transcript is kept apart (demo_transcripts), never in the assessment row.
    const [row] = await testDb.select().from(schema.demoAssessments).where(eq(schema.demoAssessments.demoId, demo.id))
    expect(JSON.stringify(row)).not.toContain('Thanks for joining')
    expect(row!.sourceChars).toBeGreaterThan(200)
  })

  it("keeps the leader's overall score for leaders only, and through a rerun", async () => {
    const { owner, leader, demo } = await seed()
    // Nothing to score before a run.
    expect((await call(leader.id, 'PATCH', `/${demo.id}/assessment/leader`, { score: 4 })).status).toBe(409)
    callProvider.mockResolvedValueOnce(answer(4, 3))
    await keep(owner.id, demo.id, TRANSCRIPT)
    await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})
    expect((await call(owner.id, 'PATCH', `/${demo.id}/assessment/leader`, { score: 5 })).status).toBe(403)
    expect((await call(leader.id, 'PATCH', `/${demo.id}/assessment/leader`, { score: 6 })).status).toBe(400)
    expect((await call(leader.id, 'PATCH', `/${demo.id}/assessment/leader`, {})).status).toBe(400)
    const scored = await call(leader.id, 'PATCH', `/${demo.id}/assessment/leader`, { score: 4, note: ' Strong opening. ' })
    expect(scored.json.data.leader).toMatchObject({ score: 4, note: 'Strong opening.', byName: 'Lee Leader' })
    expect((await call(owner.id, 'GET', `/${demo.id}/assessment`)).json.data.leader).toBeNull()

    callProvider.mockResolvedValueOnce(answer(2, 2))
    await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})
    const after = (await call(leader.id, 'GET', `/${demo.id}/assessment`)).json.data
    expect(after.result!.rubrics[0]!.scores!.zeroed).toBe(40)
    expect(after.leader).toMatchObject({ score: 4, note: 'Strong opening.' })
  })

  it('coaches without an assessment assigned, and refuses what it cannot read', async () => {
    const { owner, demo } = await seed({ assign: false })
    expect((await keep(owner.id, demo.id, 'Too short.')).json.error).toBe('errors.demo_assessment.too_short')
    expect((await keep(owner.id, demo.id, 'x'.repeat(200_001))).status).toBe(400)
    await keep(owner.id, demo.id, TRANSCRIPT)
    expect(callProvider).not.toHaveBeenCalled()
    callProvider.mockResolvedValueOnce(ok({ nonsense: true }))
    expect((await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})).json.error).toBe('errors.demo_assessment.failed')
    callProvider.mockResolvedValueOnce(answer(5, 5))
    const run = await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})
    expect(run.json.data.assigned).toEqual([])
    expect(run.json.data.result!.rubrics).toEqual([])
    expect(run.json.data.result!.analysis.summary).toContain('restore')
  })

  it('condenses a long transcript in parts before coaching', async () => {
    const { owner, demo } = await seed()
    const long = `${'Dana Lee: Here is the next step of the restore flow in detail.\n'.repeat(2200)}`
    expect(long.length).toBeGreaterThan(120_000)
    callProvider.mockResolvedValue(ok({ summary: 'ok' }))
    callProvider.mockResolvedValueOnce({ status: 'ok', text: '- part one', inputTokens: 1, outputTokens: 1 })
      .mockResolvedValueOnce({ status: 'ok', text: '- part two', inputTokens: 1, outputTokens: 1 })
      .mockResolvedValueOnce({ status: 'ok', text: '- part three', inputTokens: 1, outputTokens: 1 })
      .mockResolvedValueOnce(answer(3, 3))
    await keep(owner.id, demo.id, long)
    const run = await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})
    expect(run.status).toBe(200)
    expect(callProvider).toHaveBeenCalledTimes(4)
    expect(callProvider.mock.calls[3]![1].user).toContain('# Transcript, condensed in parts\n- part one\n- part two\n- part three')
  })

  it('does not run while AI is off for the team', async () => {
    const { owner, demo } = await seed({ aiOn: false })
    await keep(owner.id, demo.id, TRANSCRIPT)
    expect((await call(owner.id, 'GET', `/${demo.id}/assessment`)).json.data).toMatchObject({ canRun: false, blockedReason: 'team_off' })
    const run = await call(owner.id, 'POST', `/${demo.id}/assessment/run`, {})
    expect([run.status, run.json.error]).toEqual([409, 'errors.demo_assessment.team_off'])
    expect(callProvider).not.toHaveBeenCalled()
  })
})

describe('Across Your Demos (v1.621.0)', () => {
  /** Coached demos of the owner's, oldest first, one criterion level each. */
  async function coached(levels: (number | null)[]) {
    const seeded = await seed()
    let newest = seeded.demo
    for (const [i, level] of levels.entries()) {
      const [demo] = await testDb.insert(schema.demos).values({
        userId: seeded.owner.id, teamId: seeded.team.id, title: `Demo ${i}`, painLabel: 'Slow restores', scheduledStart: new Date(Date.UTC(2026, 9, i + 1)),
      }).returning()
      await testDb.insert(schema.demoAssessments).values({
        demoId: demo!.id, teamId: seeded.team.id, source: 'upload', sourceChars: 10, analysis: {}, model: 'm', runBy: seeded.owner.id,
        rubrics: [{ assessmentId: null, name: 'Demo Effectiveness', version: 1, criteria: [{ criterionId: null, name: 'Next step agreed', weight: 10, level, rationale: null, coaching: `Tip ${i}`, quotes: [] }] }],
      })
      newest = demo!
    }
    return { ...seeded, demo: newest }
  }
  const read = (as: string, demoId: string) => call<CoachingPatterns>(as, 'GET', `/${demoId}/coaching-patterns`)

  it('tells the presenter what keeps coming up and never a level; their leader reads both', async () => {
    const { owner, peer, leader, demo } = await coached([2, 4, null, 1])
    const own = (await read(owner.id, demo.id)).json.data
    expect(own).toMatchObject({ visible: true, seesLevels: false, coached: 4, themes: [{ name: 'Next step agreed', hits: 3, of: 4, cameUp: [true, false, true, true], tip: 'Tip 3' }] })
    expect(own.themes[0]).not.toHaveProperty('levels')
    expect(own.themes[0]).not.toHaveProperty('avgLevel')
    expect((await read(leader.id, demo.id)).json.data.themes[0]).toMatchObject({ levels: [2, 4, null, 1], avgLevel: 2.3 })
    // A teammate may open the demo, and is told nothing about its coaching.
    expect((await read(peer.id, demo.id)).json.data).toEqual(HIDDEN_COACHING_PATTERNS)
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('waits for the third coached demo, and follows its Role Management row', async () => {
    const { owner, leader, demo } = await coached([1, 1])
    expect((await read(owner.id, demo.id)).json.data).toMatchObject({ visible: true, coached: 2, themes: [], improving: [] })
    const grant = and(eq(schema.rolePermissions.role, 'contributor'), eq(schema.rolePermissions.pageKey, 'demos.coaching_patterns'))
    await testDb.update(schema.rolePermissions).set({ hasAccess: false }).where(grant)
    try {
      expect((await read(owner.id, demo.id)).json.data).toEqual(HIDDEN_COACHING_PATTERNS)
      expect((await read(leader.id, demo.id)).json.data.visible).toBe(true)
    } finally {
      await testDb.update(schema.rolePermissions).set({ hasAccess: true }).where(grant)
    }
  })
})
