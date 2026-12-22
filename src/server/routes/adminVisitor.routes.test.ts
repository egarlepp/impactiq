// Admin for a demo visitor (middleware/adminVisitor.ts): the listed settings
// can be read, for the demo team only, and nothing can be changed.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import type { TestDb } from '../db/testDb.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('../services/email/rule-sender.js', () => ({ sendByRule: vi.fn(async () => ({ sent: false })) }))

let server: Server | undefined
let base = ''
let visitorCookie = ''
let leaderCookie = ''
let demoTeamId = ''
let otherTeamId = ''
let otherUserId = ''
let announcementId = ''

type Row = Record<string, unknown>

async function call(method: string, path: string, cookie: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'test-browser', Cookie: cookie },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  return { status: res.status, body: await res.json() as { data: unknown; error: string | null } }
}
const get = (path: string, cookie = visitorCookie) => call('GET', path, cookie)

beforeAll(async () => {
  const schema = await import('../../../drizzle/schema.js')
  const db = (await import('../db/index.js')).db as unknown as TestDb
  const links = await import('../services/demo/accessLinks.js')
  const { issueSession } = await import('../services/auth/session.js')
  const { DEMO_LEADER_EMAIL } = await import('../services/demo/generator.js')
  const { authRouter } = await import('./auth.js')
  const { adminRouter } = await import('./admin.js')
  const { teamsRouter } = await import('./teams.js')

  const [admin] = await db.insert(schema.users).values({ oktaId: 'okta-admin', email: 'ada@example.com', displayName: 'Ada', isAppAdmin: true }).returning()
  const [leader] = await db.insert(schema.users).values({ oktaId: 'demo:leader', email: DEMO_LEADER_EMAIL, displayName: 'Lee Leader', authMethod: 'password', passwordHash: 'x' }).returning()
  const [demo] = await db.insert(schema.teams).values({ name: '[Demo] SE', slug: 'demo-se', slackWebhookUrl: 'https://hooks.example.com/demo' }).returning()
  const [other] = await db.insert(schema.teams).values({ name: 'Real team', slug: 'real-team', slackWebhookUrl: 'https://hooks.example.com/real' }).returning()
  demoTeamId = demo!.id
  otherTeamId = other!.id
  otherUserId = admin!.id
  await db.insert(schema.teamMembers).values([
    { teamId: demoTeamId, userId: leader!.id, role: 'leader' },
    { teamId: otherTeamId, userId: admin!.id, role: 'admin' },
  ])
  const [note] = await db.insert(schema.announcements).values({ teamId: demoTeamId, targetType: 'team', message: 'Hello', startDate: '2026-01-01', endDate: '2099-01-01', createdBy: admin!.id }).returning()
  announcementId = note!.id

  const app = express()
  app.use(express.json())
  app.use('/auth', authRouter)
  app.use('/api/admin', adminRouter)
  app.use('/api/teams', teamsRouter)
  server = app.listen(0)
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`

  await links.saveAccessLinkSettings({ enabled: true })
  const { token } = await links.createAccessLink({ label: 'Jamie', days: 7, createdBy: admin!.id })
  const signIn = await fetch(`${base}/auth/demo-access`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'test-browser' }, body: JSON.stringify({ token }) })
  visitorCookie = /impactiq_session=([^;]*)/.exec(signIn.headers.get('set-cookie') ?? '')?.[0] ?? ''
  // The same account signed in with its password: a plain Leader.
  leaderCookie = `impactiq_session=${await issueSession(leader!.id)}`
}, 120_000) // Loads the whole admin router and migrates a database.

afterAll(() => { server?.close() })

describe('Admin for a demo visitor', () => {
  it('reads the settings of the demo team', async () => {
    for (const path of ['keyword-rules', 'nudge-rules', 'activity-types']) {
      expect((await get(`/api/admin/teams/${demoTeamId}/${path}`)).status, path).toBe(200)
    }
    expect((await get(`/api/admin/nudge-history?teamId=${demoTeamId}`)).status).toBe(200)
    expect((await get('/api/admin/scheduling')).status).toBe(200)
  })

  it('sees no other team, and no webhook address', async () => {
    const teams = (await get('/api/admin/teams')).body.data as Row[]
    expect(teams.map((t) => t['id'])).toEqual([demoTeamId])
    expect(teams[0]!['slackWebhookUrl']).toBeNull()
    // The people list feeds name pickers: the demo team, names only.
    const people = (await get('/api/admin/users')).body.data as Row[]
    expect(people.map((u) => u['displayName'])).toEqual(['Lee Leader'])
    expect(Object.keys(people[0]!).filter((k) => /password|auth|login|role|connection/i.test(k))).toEqual([])
    for (const path of [`/teams/${otherTeamId}/keyword-rules`, `/nudge-history?teamId=${otherTeamId}`, `/users/${otherUserId}/sf-alignment`]) {
      expect((await get(`/api/admin${path}`)).status, path).toBe(403)
    }
  })

  it('is refused the security pages and any path that is not listed', async () => {
    for (const path of ['/audit', '/audit/summary', '/login-history', '/db-health', '/health-overview', '/rate-limit', '/auth-policy', '/okta-group-mappings', '/backup/status', '/updates/settings', '/ai/usage', '/mcp-activity', '/demo-data/access-links', '/role-permissions', '/not-a-route']) {
      const res = await get(`/api/admin${path}`)
      expect(res.status, path).toBe(403)
      expect(res.body.error, path).toBe('errors.demo_access.not_allowed')
    }
  })

  it('gets connection cards without who or what they connect to', async () => {
    const status = (await get('/api/admin/integrations/status')).body.data as Row
    expect(Object.keys(status).sort()).toEqual(['aiAssistant', 'microsoft', 'salesforce', 'slack', 'smtp'])
    expect((await get('/api/admin/integrations/config')).body.data).toEqual({})
    const hubspot = (await get('/api/admin/integrations/hubspot')).body.data as Row
    expect(hubspot).toMatchObject({ tokenHint: null, portalId: null, portalName: null, owners: { unmatchedUsers: [] } })
    const gong = (await get('/api/admin/integrations/gong')).body.data as Row
    expect(gong).toMatchObject({ credentialHint: null, apiBaseUrl: null, users: { unmatchedUsers: [], manualLinks: [] }, webhook: { url: null } })
    const access = (await get('/api/admin/integrations/gong/transcript-access')).body.data as Row[]
    expect(access.map((r) => r['teamId'])).toEqual([demoTeamId])
  })

  it('changes nothing, not even on the demo team', async () => {
    const writes: Array<[string, string]> = [
      ['POST', `/api/admin/teams/${demoTeamId}/keyword-rules`],
      ['PATCH', `/api/admin/teams/${demoTeamId}`],
      ['PUT', '/api/admin/integrations/hubspot'],
      ['DELETE', `/api/admin/teams/${demoTeamId}`],
      ['POST', '/api/admin/scheduling/digest_worker/run-now'],
      ['POST', `/api/teams/${demoTeamId}/announcements`],
      ['PATCH', `/api/teams/${demoTeamId}/announcements/${announcementId}`],
      ['DELETE', `/api/teams/${demoTeamId}/announcements/${announcementId}`],
    ]
    for (const [method, path] of writes) {
      const res = await call(method, path, visitorCookie, {})
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(res.body.error, `${method} ${path}`).toBe('errors.demo_access.read_only')
    }
    expect((await get(`/api/teams/${demoTeamId}/announcements`)).body.data).toHaveLength(1)
  })

  it('opens nothing for the same account signed in the normal way', async () => {
    expect((await get(`/api/admin/teams/${demoTeamId}/keyword-rules`, leaderCookie)).status).toBe(403)
    expect((await get('/api/admin/scheduling', leaderCookie)).status).toBe(403)
  })
})
