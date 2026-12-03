// Microsoft Teams as the call transcript provider (v1.519.0) against pglite.
// Graph is stubbed: nothing leaves the test.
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
vi.mock('../services/config/integrations.js', async () => {
  const actual = await vi.importActual<typeof import('../services/config/integrations.js')>('../services/config/integrations.js')
  return { ...actual, getMsIntegrationConfig: () => ({ clientId: 'client', clientSecret: 'secret', tenantId: 'tenant' }) }
})

let schema: typeof import('../../../drizzle/schema.js')
let provider: typeof import('../services/transcripts/provider.js')
let teams: typeof import('../services/teams/transcripts.js')
let testDb: TestDb
let base = ''
let currentUserId = ''
const realFetch = globalThis.fetch
const JOIN_URL = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%7d'
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v Dana Reyes>Welcome.</v>\n\n00:00:03.000 --> 00:00:04.000\n<v Lee Park>Thanks.</v>\n'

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
  teams = await import('../services/teams/transcripts.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const { gongRouter } = await import('./gong.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/gong', gongRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

beforeEach(async () => {
  await testDb.delete(schema.activityGongCalls)
  await testDb.delete(schema.gongLinkDismissals)
  await testDb.delete(schema.gongTranscriptCache)
  await testDb.delete(schema.gongCalls)
  await testDb.delete(schema.outlookEvents)
  await provider.setActiveTranscriptProvider('teams')
})

afterEach(() => { vi.unstubAllGlobals() })

const now = Date.now()
const start = new Date(now - 3 * 3600_000)
const end = new Date(now - 2 * 3600_000)

async function seed(opts: { sensitivity?: string; connect?: boolean } = {}) {
  const { encryptToken } = await import('../services/config/crypto.js')
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const email = `${crypto.randomUUID()}@example.com`
  const [user] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email, displayName: 'Dana Reyes' }).returning()
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: user!.id, role: 'contributor' })
  if (opts.connect !== false) {
    await testDb.insert(schema.userIntegrations).values({
      userId: user!.id, provider: 'microsoft', accessTokenEncrypted: encryptToken('ms-access-token'), expiresAt: new Date(now + 3600_000),
    })
  }
  const eventId = `evt-${crypto.randomUUID()}`
  await testDb.insert(schema.outlookEvents).values({
    id: eventId, userId: user!.id, subject: 'Acme demo', startDatetime: start, endDatetime: end,
    organizerName: 'Dana Reyes', organizerEmail: email, attendees: [{ name: 'Lee Park', email: 'lee@example.com' }],
    sensitivity: opts.sensitivity ?? 'normal', onlineMeetingUrl: JOIN_URL,
  })
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const [act] = await testDb.insert(schema.activities).values({
    userId: user!.id, teamId: team!.id, title: 'Acme demo', activityTypeId: type!.id, status: 'submitted',
    startDatetime: start, endDatetime: end, effortHours: '1.00', outlookEventId: eventId,
  }).returning()
  currentUserId = user!.id
  return { act: act!, user: user!, eventId }
}

function stubGraph(opts: { refuse?: boolean } = {}) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith(base)) return realFetch(url, init)
    calls.push(url)
    expect(url.startsWith('https://graph.microsoft.com/v1.0/me/onlineMeetings')).toBe(true)
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer ms-access-token')
    if (opts.refuse) return new Response('{}', { status: 403 })
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.includes('/content')) return new Response(VTT, { status: 200, headers: { 'content-type': 'text/vtt' } })
    if (url.includes('/transcripts')) return json({ value: [
      { id: 'T-now', createdDateTime: new Date(start.getTime() + 60_000).toISOString(), endDateTime: end.toISOString() },
      { id: 'T-last-week', createdDateTime: new Date(start.getTime() - 7 * 86400_000).toISOString() },
    ] })
    return json({ value: [{ id: 'MEETING/1' }] })
  }))
  return calls
}

describe('Microsoft Teams transcripts', () => {
  it('is ready once the Microsoft integration is set up, and asks for the meeting permissions only then', async () => {
    const { microsoftScopes } = await import('../services/auth/microsoft.js')
    expect(await provider.isTranscriptProviderLive('teams')).toBe(true)
    expect(await microsoftScopes()).toContain('OnlineMeetingTranscript.Read.All')
    await provider.setActiveTranscriptProvider('gong')
    expect(await provider.isTranscriptProviderLive('teams')).toBe(false)
    expect(await microsoftScopes()).not.toContain('OnlineMeetingTranscript.Read.All')
  })

  it('finds a meeting\'s transcript, links it to the activity and serves it once', async () => {
    const { act, eventId } = await seed()
    const calls = stubGraph()
    const result = await teams.indexTeamsTranscripts()
    expect(result).toMatchObject({ meetings: 1, found: 1, linked: 1, noPermission: 0 })
    expect(calls[0]).toContain('%24filter=JoinWebUrl+eq+%27https')
    expect(calls[1]).toBe('https://graph.microsoft.com/v1.0/me/onlineMeetings/MEETING%2F1/transcripts')

    const linked = ((await call('GET', `/activities/${act.id}/calls`)).json.data as { calls: Array<{ id: string; linkMethod: string; title: string; canRead: boolean }> }).calls
    expect(linked).toHaveLength(1)
    expect(linked[0]).toMatchObject({ linkMethod: 'calendar_event', title: 'Acme demo', canRead: true })
    const callId = linked[0]!.id
    expect(callId).toMatch(/^teams-[a-f0-9]{32}$/)

    const first = await call('GET', `/activities/${act.id}/calls/${callId}/transcript`)
    expect(first.status).toBe(200)
    const view = first.json.data as { monologues: Array<{ speakerId: string }>; parties: Array<{ name: string | null; speakerId: string | null; email: string | null }> }
    expect(view.monologues.map((m) => m.speakerId)).toEqual(['Dana Reyes', 'Lee Park'])
    expect(view.parties.find((p) => p.speakerId === 'Lee Park')?.email).toBe('lee@example.com')
    expect(calls[2]).toBe('https://graph.microsoft.com/v1.0/me/onlineMeetings/MEETING%2F1/transcripts/T-now/content?%24format=text%2Fvtt')
    await call('GET', `/activities/${act.id}/calls/${callId}/transcript`)
    expect(calls).toHaveLength(3)

    // The meeting is done: a later pass asks nothing.
    await teams.indexTeamsTranscripts()
    expect(calls).toHaveLength(3)
    const [ev] = await testDb.select().from(schema.outlookEvents)
    expect(ev!.id).toBe(eventId)
    expect(ev!.teamsCheckedAt).not.toBeNull()
  })

  it('never looks a private meeting up', async () => {
    await seed({ sensitivity: 'private' })
    const calls = stubGraph()
    expect(await teams.indexTeamsTranscripts()).toMatchObject({ meetings: 0, found: 0 })
    expect(calls).toEqual([])
  })

  it('skips a person Graph refuses and a person with no connection', async () => {
    await seed()
    const calls = stubGraph({ refuse: true })
    expect(await teams.indexTeamsTranscripts()).toMatchObject({ found: 0, noPermission: 1 })
    expect(calls).toHaveLength(1)
    await testDb.delete(schema.outlookEvents)
    await seed({ connect: false })
    expect(await teams.indexTeamsTranscripts()).toMatchObject({ meetings: 0, found: 0 })
    expect(calls).toHaveLength(1)
  })

  it('looks the activity\'s own meeting up when its Transcripts tab opens', async () => {
    const { act } = await seed()
    const calls = stubGraph()
    await call('GET', `/activities/${act.id}/suggestions`)
    expect(calls).toHaveLength(2)
    expect(((await call('GET', `/activities/${act.id}/calls`)).json.data as { calls: unknown[] }).calls).toHaveLength(1)
  })

  it('does not put back a link someone removed', async () => {
    const { act, user } = await seed()
    stubGraph()
    await teams.indexTeamsTranscripts()
    const [link] = await testDb.select().from(schema.activityGongCalls)
    await testDb.delete(schema.activityGongCalls)
    await testDb.insert(schema.gongLinkDismissals).values({ activityId: act.id, gongCallId: link!.gongCallId, dismissedBy: user.id })
    await testDb.delete(schema.gongCalls)
    await testDb.update(schema.outlookEvents).set({ teamsCheckedAt: null })
    await teams.indexTeamsTranscripts()
    expect(await testDb.select().from(schema.activityGongCalls)).toHaveLength(0)
    expect(await testDb.select().from(schema.gongCalls)).toHaveLength(1)
  })
})
