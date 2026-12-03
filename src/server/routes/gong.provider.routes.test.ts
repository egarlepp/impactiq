// Call Transcripts provider switch (v1.517.0) against pglite: only the active
// provider's calls are suggested or linked, a transcript of the other
// provider is read from the cache only, and a Granola transcript is fetched
// from Granola's fixed host and cached. No provider is really called.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('../services/audit/log.js', () => ({ logAudit: async () => {} }))

let schema: typeof import('../../../drizzle/schema.js')
let provider: typeof import('../services/transcripts/provider.js')
let testDb: TestDb
let base = ''
let currentUserId = ''
const realFetch = globalThis.fetch
const GRANOLA_ID = 'granola-not_1d3tmYTlCICgjy'

async function call(method: string, path: string, body?: unknown) {
  const res = await realFetch(`${base}/api/gong${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: unknown; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  provider = await import('../services/transcripts/provider.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  await (await import('../services/gong/config.js')).updateGongSettings({ accessKey: 'gong-access-key-0001', accessKeySecret: 'gong-access-secret-0001' })
  await (await import('../services/granola/config.js')).saveGranolaSettings({ apiKey: 'grn_test_key_0001' })
  const { gongRouter } = await import('./gong.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/gong', gongRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

const start = new Date('2026-10-28T15:00:00Z')

beforeEach(async () => {
  await testDb.delete(schema.activityGongCalls)
  await testDb.delete(schema.gongLinkDismissals)
  await testDb.delete(schema.gongTranscriptCache)
  await testDb.delete(schema.gongCalls)
  await provider.setActiveTranscriptProvider('gong')
})

afterEach(() => { vi.unstubAllGlobals() })

async function seed() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const email = `${crypto.randomUUID()}@example.com`
  const [user] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email, displayName: 'U' }).returning()
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: user!.id, role: 'contributor' })
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const [act] = await testDb.insert(schema.activities).values({
    userId: user!.id, teamId: team!.id, title: 'Acme demo', activityTypeId: type!.id, status: 'submitted',
    startDatetime: start, endDatetime: new Date(start.getTime() + 3600_000), effortHours: '1.00', outlookEventId: null,
  }).returning()
  const at = new Date(start.getTime() + 120_000)
  await testDb.insert(schema.gongCalls).values([
    { id: '777', title: 'Acme demo', startedAt: at, durationS: 1800, partyEmails: [email] },
    {
      id: GRANOLA_ID, title: 'Acme demo', startedAt: at, durationS: 1800, partyEmails: [email], primaryUserId: email,
      parties: [{ name: 'Dana Reyes', email, title: null, affiliation: 'unknown', speakerId: null, gongUserId: null }],
    },
  ])
  currentUserId = user!.id
  return { act: act!, email }
}

function stubGranola(transcript: unknown) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith(base)) return realFetch(url, init)
    calls.push(url)
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer grn_test_key_0001')
    return new Response(JSON.stringify(transcript), { status: 200, headers: { 'content-type': 'application/json' } })
  }))
  return calls
}

describe('Call Transcripts provider', () => {
  it('defaults to Gong and names the active provider', async () => {
    await testDb.delete(schema.systemSettings)
    await (await import('../services/gong/config.js')).updateGongSettings({ accessKey: 'gong-access-key-0001', accessKeySecret: 'gong-access-secret-0001' })
    await (await import('../services/granola/config.js')).saveGranolaSettings({ apiKey: 'grn_test_key_0001' })
    expect((await call('GET', '/provider')).json.data).toEqual({ provider: 'gong' })
    await provider.setActiveTranscriptProvider('granola')
    expect((await call('GET', '/provider')).json.data).toEqual({ provider: 'granola' })
    expect(await provider.getTranscriptProviderState()).toEqual({ provider: 'granola', configured: { gong: true, granola: true, teams: false, kaia: false } })
  })

  it('suggests and links only the active provider\'s calls', async () => {
    const { act } = await seed()
    const ids = async () => ((await call('GET', `/activities/${act.id}/suggestions`)).json.data as Array<{ id: string }>).map((s) => s.id)
    expect(await ids()).toEqual(['777'])
    expect((await call('POST', `/activities/${act.id}/calls`, { gongCallId: GRANOLA_ID })).status).toBe(404)

    await provider.setActiveTranscriptProvider('granola')
    expect(await ids()).toEqual([GRANOLA_ID])
    expect(((await call('GET', `/activities/${act.id}/search?q=Acme`)).json.data as Array<{ id: string }>).map((s) => s.id)).toEqual([GRANOLA_ID])
    expect((await call('POST', `/activities/${act.id}/calls`, { gongCallId: '777' })).status).toBe(404)
    expect((await call('POST', `/activities/${act.id}/calls`, { gongCallId: GRANOLA_ID })).status).toBe(200)
  })

  it('fetches a Granola transcript once, caches it and names its speakers', async () => {
    const { act } = await seed()
    await provider.setActiveTranscriptProvider('granola')
    await call('POST', `/activities/${act.id}/calls`, { gongCallId: GRANOLA_ID })
    const calls = stubGranola({
      transcript: [
        { speaker: { source: 'microphone', attribution: 'me' }, text: 'Welcome.', start_time: '2026-10-28T15:00:10Z' },
        { speaker: { source: 'speaker', name: 'Lee Park' }, text: 'Thanks.', start_time: '2026-10-28T15:00:14Z' },
      ],
      hasMore: false,
      cursor: null,
    })
    const first = await call('GET', `/activities/${act.id}/calls/${GRANOLA_ID}/transcript`)
    expect(first.status).toBe(200)
    const view = first.json.data as { monologues: Array<{ speakerId: string }>; parties: Array<{ name: string | null; speakerId: string | null }> }
    expect(view.monologues).toHaveLength(2)
    expect(view.parties.find((p) => p.speakerId === '@me')?.name).toBe('Dana Reyes')
    expect(view.parties.find((p) => p.speakerId === 'Lee Park')?.name).toBe('Lee Park')
    expect(calls).toEqual(['https://public-api.granola.ai/v1/notes/not_1d3tmYTlCICgjy/transcript?page_size=100'])
    expect((await call('GET', `/activities/${act.id}/calls/${GRANOLA_ID}/transcript`)).status).toBe(200)
    expect(calls).toHaveLength(1)
  })

  it('reads a call of the provider that is no longer active from the cache only', async () => {
    const { act } = await seed()
    await provider.setActiveTranscriptProvider('granola')
    await call('POST', `/activities/${act.id}/calls`, { gongCallId: GRANOLA_ID })
    await provider.setActiveTranscriptProvider('gong')
    const calls = stubGranola({ transcript: [], hasMore: false, cursor: null })
    // The link is still on the activity, but Granola is not asked.
    expect(((await call('GET', `/activities/${act.id}/calls`)).json.data as { calls: unknown[] }).calls).toHaveLength(1)
    const r = await call('GET', `/activities/${act.id}/calls/${GRANOLA_ID}/transcript`)
    expect(r.status).toBe(404)
    expect(r.json.error).toBe('errors.transcripts.not_ready')
    expect(calls).toEqual([])
    await testDb.insert(schema.gongTranscriptCache).values({ gongCallId: GRANOLA_ID, monologues: [{ speakerId: null, topic: null, sentences: [{ start: 0, text: 'Kept.' }] }] })
    expect((await call('GET', `/activities/${act.id}/calls/${GRANOLA_ID}/transcript`)).status).toBe(200)
    expect(calls).toEqual([])
  })

  it('holds each provider\'s jobs unless it is the active one', async () => {
    expect(await provider.isTranscriptProviderLive('gong')).toBe(true)
    expect(await provider.isTranscriptProviderLive('granola')).toBe(false)
    await provider.setActiveTranscriptProvider('granola')
    expect(await provider.isTranscriptProviderLive('gong')).toBe(false)
    expect(await provider.isTranscriptProviderLive('granola')).toBe(true)
  })
})
