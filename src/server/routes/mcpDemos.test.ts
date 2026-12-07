// MCP tools for Demos, Playbooks and copied documentation (v1.556.0), against pglite: each answers only what the caller
// could read in the app, never notes, review text or people, and nothing while Demos is off.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import type { TestDb } from '../db/testDb.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let tools: typeof import('./mcpDemos.js')
const ids = { rep: '', peer: '', outsider: '', team: '', otherTeam: '', vault: '', draft: '', foreign: '', live: '', paused: '', upcoming: '', peerDemo: '', foreignDemo: '' }
const NOW = new Date('2026-12-07T15:00:00Z')
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)

async function setDemos(enabled: boolean) {
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled })
}

async function user(name: string): Promise<string> {
  const [row] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${name.replace(/\s+/g, '.').toLowerCase()}@example.com`, displayName: name }).returning()
  return row!.id
}

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  tools = await import('./mcpDemos.js')
  await testDb.delete(schema.demoOpenQuestions)
  await testDb.delete(schema.demoRoles)
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  const [otherTeam] = await testDb.insert(schema.teams).values({ name: 'Other Team', slug: `other-${crypto.randomUUID()}` }).returning()
  ids.team = team!.id
  ids.otherTeam = otherTeam!.id
  ids.rep = await user('Rep One')
  ids.peer = await user('Rep Two')
  ids.outsider = await user('Other Rep')
  await testDb.insert(schema.teamMembers).values([
    { teamId: ids.team, userId: ids.rep, role: 'contributor' },
    { teamId: ids.team, userId: ids.peer, role: 'contributor' },
    { teamId: ids.otherTeam, userId: ids.outsider, role: 'contributor' },
  ])
  const product = async (name: string, demoStatus: 'draft' | 'published', teamId: string) => {
    const [row] = await testDb.insert(schema.products).values({ name, demoStatus }).returning()
    await testDb.insert(schema.productTeams).values({ productId: row!.id, teamId })
    return row!.id
  }
  ids.vault = await product('Acme Vault', 'published', ids.team)
  ids.draft = await product('Acme Draft', 'draft', ids.team)
  ids.foreign = await product('Acme Elsewhere', 'published', ids.otherTeam)
  await testDb.insert(schema.demoSteps).values([
    { productId: ids.vault, position: 0, title: 'Vault welcome', durationMinutes: 5, role: 'opening' },
    { productId: ids.vault, position: 1, title: 'Vault zephyr restore', durationMinutes: 10, role: 'core', talkTrack: ['Show the zephyr restore'] },
    { productId: ids.draft, position: 0, title: 'Draft zephyr step', durationMinutes: 5, role: 'core' },
    { productId: ids.foreign, position: 0, title: 'Foreign zephyr step', durationMinutes: 5, role: 'core' },
  ])
  await testDb.insert(schema.demoObjections).values([
    { productId: ids.vault, position: 0, question: 'Is zephyr costly?', answer: 'Priced per site.' },
    // Waiting for approval: never offered outside Playbooks.
    { productId: ids.vault, position: 1, question: 'Unapproved zephyr worry?', answer: 'Not yet.', approvedAt: null },
  ])
  await testDb.insert(schema.demoRoles).values([
    { label: 'CISO', groupLabel: 'Security', goals: 'Pass the zephyr audit', frustrations: 'Vague answers' },
    { label: 'Pending persona', groupLabel: 'Security', goals: 'zephyr', approvedAt: null },
  ])

  const demo = async (userId: string, teamId: string, title: string, extra: Record<string, unknown> = {}) => {
    const [row] = await testDb.insert(schema.demos).values({ userId, teamId, title, notes: 'secret plan notes', ...extra }).returning()
    await testDb.insert(schema.demoProducts).values({ demoId: row!.id, productId: ids.vault, position: 0 })
    return row!.id
  }
  ids.live = await demo(ids.rep, ids.team, 'Live demo', { scheduledStart: minutesAgo(30), meetingMinutes: 60, runStartedAt: minutesAgo(25), runPausedSeconds: 60 })
  ids.paused = await demo(ids.rep, ids.team, 'Paused demo', { scheduledStart: minutesAgo(90), meetingMinutes: 60, runStartedAt: minutesAgo(80), runPausedAt: minutesAgo(10) })
  ids.upcoming = await demo(ids.rep, ids.team, 'Upcoming demo', { scheduledStart: new Date(NOW.getTime() + 86_400_000), meetingMinutes: 30 })
  ids.peerDemo = await demo(ids.peer, ids.team, 'Peer demo', { scheduledStart: minutesAgo(3000), meetingMinutes: 30, outcomeSummary: 'secret review text' })
  ids.foreignDemo = await demo(ids.outsider, ids.otherTeam, 'Foreign demo', { scheduledStart: minutesAgo(60) })
  await setDemos(true)
})

describe('the Demos switch', () => {
  it('answers nothing while Demos is off', async () => {
    await setDemos(false)
    expect((await tools.mcpDemosList(ids.rep, { scope: 'team', state: 'any', limit: 25 }, NOW)).error).toBe('demos_off')
    expect((await tools.mcpDemoGet(ids.rep, ids.live, NOW)).error).toBe('demos_off')
    expect((await tools.mcpPlaybooksSearch(ids.rep, { q: 'zephyr', limit: 10 })).error).toBe('demos_off')
    expect((await tools.mcpDocsSearch(ids.rep, { q: 'zephyr', limit: 6 })).error).toBe('demos_off')
    await setDemos(true)
  })
})

describe('demos.list and demos.get', () => {
  it("lists the caller's team's demos with Live and Paused, never another team's", async () => {
    const team = await tools.mcpDemosList(ids.rep, { scope: 'team', state: 'any', limit: 25 }, NOW)
    expect(team.data.map((d) => d.title).sort()).toEqual(['Live demo', 'Paused demo', 'Peer demo', 'Upcoming demo'])
    const byTitle = new Map(team.data.map((d) => [d.title, d]))
    expect(byTitle.get('Live demo')!.live).toEqual({ state: 'live', seconds: 24 * 60 })
    expect(byTitle.get('Paused demo')!.live).toEqual({ state: 'paused', seconds: 600 })
    expect(byTitle.get('Peer demo')!.isOwner).toBe(false)
    expect(byTitle.get('Live demo')!.products).toEqual(['Acme Vault'])
    // Notes and review text are never part of the answer.
    expect(JSON.stringify(team)).not.toContain('secret')
  })

  it('filters by scope and state', async () => {
    const mine = await tools.mcpDemosList(ids.peer, { scope: 'mine', state: 'any', limit: 25 }, NOW)
    expect(mine.data.map((d) => d.title)).toEqual(['Peer demo'])
    const running = await tools.mcpDemosList(ids.rep, { scope: 'team', state: 'in_progress', limit: 25 }, NOW)
    expect(running.data.map((d) => d.title).sort()).toEqual(['Live demo', 'Paused demo'])
    const upcoming = await tools.mcpDemosList(ids.rep, { scope: 'team', state: 'upcoming', limit: 25 }, NOW)
    expect(upcoming.data.map((d) => d.title)).toEqual(['Upcoming demo'])
    const review = await tools.mcpDemosList(ids.rep, { scope: 'team', state: 'needs_review', limit: 25 }, NOW)
    expect(review.data.map((d) => d.title)).toEqual(['Peer demo'])
  })

  it("gets a teammate's demo with its plan, and answers not_found for one the caller can't read", async () => {
    const got = await tools.mcpDemoGet(ids.rep, ids.peerDemo, NOW)
    expect(got.data!.title).toBe('Peer demo')
    expect(got.data!.plan.steps.map((s) => s.title)).toEqual(['Vault welcome', 'Vault zephyr restore'])
    expect(JSON.stringify(got)).not.toContain('secret')
    expect((await tools.mcpDemoGet(ids.rep, ids.foreignDemo, NOW)).error).toBe('not_found')
    expect((await tools.mcpDemoGet(ids.rep, crypto.randomUUID(), NOW)).error).toBe('not_found')
  })
})

describe('playbooks.search', () => {
  it("finds approved content of the team's published products only", async () => {
    const res = await tools.mcpPlaybooksSearch(ids.rep, { q: 'zephyr', limit: 10 })
    expect(res.data.products.map((p) => p['product'])).toEqual(['Acme Vault'])
    const vault = res.data.products[0]!
    expect((vault['steps'] as { title: string }[]).map((s) => s.title)).toEqual(['Vault zephyr restore'])
    expect((vault['objections'] as { question: string }[]).map((o) => o.question)).toEqual(['Is zephyr costly?'])
    expect(res.data.personas.map((p) => p.label)).toEqual(['CISO'])
  })

  it('narrows by kind and refuses a team the caller is not on', async () => {
    const res = await tools.mcpPlaybooksSearch(ids.rep, { q: 'zephyr', kinds: ['objections'], limit: 10 })
    expect(Object.keys(res.data.products[0]!).sort()).toEqual(['objections', 'product', 'productId'])
    expect(res.data.personas).toEqual([])
    expect((await tools.mcpPlaybooksSearch(ids.rep, { q: 'zephyr', teamId: ids.otherTeam, limit: 10 })).error).toBe('team_not_accessible')
  })
})

describe('docs.search', () => {
  it("searches the copied documentation of the caller's published products, with matched words in bold", async () => {
    const source = async (name: string, productId: string, body: string) => {
      const [src] = await testDb.insert(schema.docSources).values({ name, location: 'acme/docs', allProducts: false, enabled: true, pageCount: 1 }).returning()
      await testDb.insert(schema.docSourceProducts).values({ sourceId: src!.id, productId })
      const [page] = await testDb.insert(schema.docPages).values({
        sourceId: src!.id, path: `${name}.md`, url: `https://example.com/${encodeURIComponent(name)}`, title: `${name} guide`, revision: 'r1', bytes: body.length, fetchedAt: new Date(),
      }).returning()
      await testDb.insert(schema.docChunks).values({ pageId: page!.id, sourceId: src!.id, position: 0, heading: 'Zephyr retention', body })
    }
    await source('Vault docs', ids.vault, 'Vault keeps zephyr backups for thirty days.')
    await source('Draft docs', ids.draft, 'The draft product keeps zephyr backups for one day.')
    await source('Foreign docs', ids.foreign, 'Another team keeps zephyr backups for a year.')
    const res = await tools.mcpDocsSearch(ids.rep, { q: 'zephyr', limit: 6 })
    expect(res.data.map((h) => h.source)).toEqual(['Vault docs'])
    expect(res.data[0]!.snippet).toContain('**zephyr**')
    expect((await tools.mcpDocsSearch(ids.rep, { q: 'zephyr', productId: ids.draft, limit: 6 })).error).toBe('not_found')
    expect((await tools.mcpDocsSearch(ids.rep, { q: 'zephyr', productId: ids.foreign, limit: 6 })).error).toBe('not_found')
    expect((await tools.mcpDocsSearch(ids.outsider, { q: 'zephyr', limit: 6 })).data.map((h) => h.source)).toEqual(['Foreign docs'])
    await testDb.delete(schema.docSources)
  })
})

describe('plainSnippet', () => {
  it("turns the app's match markers into bold", () => {
    expect(tools.plainSnippet('a ⟦b⟧ c')).toBe('a **b** c')
  })
})
