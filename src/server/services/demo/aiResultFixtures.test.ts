// pglite-backed: the saved AI results Demo Data brings along (v1.620.0) read as
// up to date, point at real sources, cost no AI call and go on Remove.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { and, eq, inArray } from 'drizzle-orm'
import type { TestDb } from '../../db/testDb.js'
import { DISCOVERY_TOPICS } from '../../../shared/dealDiscovery.js'
import { figuresHeld } from '../../../shared/citedAnswer.js'
import { DISCOVERY_FINDS, LOST_DEAL_FIXTURES } from './aiResultFixtures.js'
import { SCRIPTS } from './gongFixtures.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let gen: typeof import('./generator.js')
let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let adminId: string

beforeAll(async () => {
  gen = await import('./generator.js')
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-ai', email: 'ai-admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  adminId = admin!.id
})

afterEach(async () => { await gen.removeDemoData() })

describe('sample AI results in Demo Data', () => {
  it('saves results that read as current, and removes them', async () => {
    const { teamId } = await gen.generateDemoData({ contributorCount: 5, weeksBack: 12, includeAdmin: true, adminUserId: adminId, enableDemos: true })

    const { closedLostAiStatus, closedLostAiView } = await import('../dashboards/closedLostAi.js')
    expect((await closedLostAiStatus(adminId, teamId)).written.sort()).toEqual(LOST_DEAL_FIXTURES.map((d) => d.oppId).sort())
    for (const deal of LOST_DEAL_FIXTURES) {
      const view = await closedLostAiView(adminId, teamId, deal.oppId)
      expect(view?.review).toMatchObject({ outdated: false })
      // Every point is shown, so every note it names is there for a leader to open.
      expect(view!.review!.stated).toHaveLength(deal.stated.length)
      expect(view!.review!.concerns).toHaveLength(deal.concerns.length)
      expect(view!.review!.open).toHaveLength(deal.open.length)
      const noteIds = view!.sources.map((s) => s.key.replace('note:', ''))
      const bodies = (await testDb.select().from(schema.activityNotes).where(inArray(schema.activityNotes.id, noteIds))).map((n) => n.body)
      expect(bodies.sort()).toEqual([...deal.notes].sort())
    }

    const { dealDiscoveryView } = await import('../dashboards/dealDiscovery.js')
    const reads = await testDb.select().from(schema.dealDiscoveryReads).where(eq(schema.dealDiscoveryReads.teamId, teamId))
    expect(reads.length).toBeGreaterThan(5)
    const statuses = new Set<string>()
    for (const oppId of new Set(reads.map((r) => r.crmOppId))) {
      const view = await dealDiscoveryView(adminId, teamId, oppId)
      expect(view.calls.length).toBeGreaterThan(0)
      expect(view.calls.every((c) => c.state === 'read')).toBe(true)
      expect(view.items.find((i) => i.topic === 'competition')?.status).toBe('missing')
      for (const i of view.items) statuses.add(i.status)
      // Each find opens the transcript at a line that exists.
      for (const f of view.items.flatMap((i) => i.finds)) {
        const [t] = await testDb.select().from(schema.gongTranscriptCache).where(eq(schema.gongTranscriptCache.gongCallId, f.callId))
        expect((t!.monologues as { sentences: { start: number }[] }[]).some((m) => m.sentences[0]?.start === f.startMs)).toBe(true)
      }
    }
    expect(statuses).toEqual(new Set(['missing', 'unanswered', 'answered']))

    const { detectAnomalies } = await import('../dashboards/anomalies.js')
    const { summarizable, whatChangedSummaryView } = await import('../dashboards/whatChangedSummary.js')
    const { anomalyMessage } = await import('../webhooks/anomalyScan.js')
    const { findingKey } = await import('../../../shared/whatChangedSummary.js')
    const result = await detectAnomalies({ teamIds: [teamId], productCond: null })
    const summary = await whatChangedSummaryView(adminId, teamId, result)
    expect(summary?.summary?.outdated).toBe(false)
    expect(summary!.summary!.sentences.length).toBeGreaterThan(0)
    const messages = new Map(summarizable(result.anomalies).map((a) => [findingKey(a), anomalyMessage(a, 'CRM')]))
    for (const s of summary!.summary!.sentences) {
      expect(s.findings.every((k) => messages.has(k))).toBe(true)
      expect(figuresHeld(s.text, s.findings.map((k) => messages.get(k)).join(' '))).toBe(true)
    }

    expect(await testDb.select().from(schema.aiRequests)).toHaveLength(0)
    await gen.removeDemoData()
    expect(await testDb.select().from(schema.closedLostAiReviews)).toHaveLength(0)
    expect(await testDb.select().from(schema.dealDiscoveryReads)).toHaveLength(0)
    expect(await testDb.select().from(schema.whatChangedSummaries)).toHaveLength(0)
  })

  it('leaves no call half read when Demos is turned on after Generate', async () => {
    const { setDemosSettings } = await import('../demos/settings.js')
    await setDemosSettings({ enabled: false })
    const { teamId } = await gen.generateDemoData({ contributorCount: 3, weeksBack: 6, includeAdmin: true, adminUserId: adminId })
    await setDemosSettings({ enabled: true })
    const { dealDiscoveryView } = await import('../dashboards/dealDiscovery.js')
    const [read] = await testDb.select().from(schema.dealDiscoveryReads).where(eq(schema.dealDiscoveryReads.teamId, teamId)).limit(1)
    const view = await dealDiscoveryView(adminId, teamId, read!.crmOppId)
    expect(view.items.length).toBeGreaterThan(DISCOVERY_TOPICS.length)
    expect(view.calls.every((c) => c.state === 'read')).toBe(true)
  })

  it('skips a lost deal that closed before the generated weeks', async () => {
    const { teamId } = await gen.generateDemoData({ contributorCount: 2, weeksBack: 1, includeAdmin: false, adminUserId: adminId })
    const onOld = await testDb.select().from(schema.activities).where(and(eq(schema.activities.teamId, teamId), eq(schema.activities.crmWhatId, 'demo-opp-010')))
    expect(onOld).toHaveLength(0)
    expect((await testDb.select().from(schema.closedLostAiReviews)).map((r) => r.crmOppId)).not.toContain('demo-opp-010')
  })

  it('points every sample find at a line of its script', () => {
    for (const [kind, finds] of Object.entries(DISCOVERY_FINDS)) {
      const lines = SCRIPTS[kind as keyof typeof SCRIPTS].lines
      for (const f of [...Object.values(finds.topics), ...Object.values(finds.questions)]) {
        expect(lines[f.line], `${kind} line ${f.line}`).toBeDefined()
        expect(figuresHeld(f.text, lines.map(([, t]) => t).join(' '))).toBe(true)
      }
    }
  })
})
