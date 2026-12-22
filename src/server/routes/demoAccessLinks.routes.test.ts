// Personal access links to the demo leader account (v1.608.0): sign-in,
// revoke, expiry, and what a link session may not do.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
// New-sign-in alerts would try to send email.
vi.mock('../services/email/rule-sender.js', () => ({ sendByRule: vi.fn(async () => ({ sent: false })) }))

let schema: typeof import('../../../drizzle/schema.js')
let links: typeof import('../services/demo/accessLinks.js')
let session: typeof import('../services/auth/session.js')
let testDb: TestDb
let app: express.Express
let adminId = ''
let leaderId = ''

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  links = await import('../services/demo/accessLinks.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const { authRouter } = await import('./auth.js')
  const { demoAccessLinkRoutes } = await import('./admin/demoAccessLinks.js')
  const { requireAuth } = await import('../middleware/auth.js')
  session = await import('../services/auth/session.js')
  const { DEMO_LEADER_EMAIL } = await import('../services/demo/generator.js')
  const [a] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin', email: 'ada@example.com', displayName: 'Ada', isAppAdmin: true }).returning()
  const [l] = await testDb.insert(schema.users).values({ oktaId: 'demo:leader', email: DEMO_LEADER_EMAIL, displayName: 'Lee Leader', authMethod: 'password', passwordHash: 'x' }).returning()
  adminId = a!.id
  leaderId = l!.id
  app = express()
  // Tests pick the caller's IP through X-Forwarded-For.
  app.set('trust proxy', true)
  app.use(express.json())
  app.use('/auth', authRouter)
  app.use('/api/admin', requireAuth, demoAccessLinkRoutes)
})

beforeEach(async () => {
  await testDb.delete(schema.sessions)
  await testDb.delete(schema.demoAccessLinks)
  await links.saveAccessLinkSettings({ enabled: true })
})

async function call(method: string, path: string, opts: { body?: unknown; cookie?: string; ua?: string; host?: string } = {}) {
  const server = app.listen(0)
  try {
    const { port } = server.address() as AddressInfo
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'User-Agent': opts.ua ?? 'test-browser' }
    if (opts.cookie) headers['Cookie'] = opts.cookie
    if (opts.host) headers['X-Forwarded-For'] = opts.host
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers, ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}) })
    const setCookie = res.headers.get('set-cookie') ?? ''
    const cookie = /impactiq_session=([^;]*)/.exec(setCookie)?.[0] ?? null
    return { status: res.status, body: await res.json() as { data: unknown; error: string | null }, cookie }
  } finally {
    server.close()
  }
}

// The sign-in route allows 10 tries per IP per 15 minutes, so each test signs
// in from its own address.
let hostN = 1
function nextHost(): string { hostN += 1; return `10.0.0.${hostN}` }
let host = nextHost()
beforeEach(() => { host = nextHost() })

async function signIn(token: string, ua = 'test-browser') {
  return call('POST', '/auth/demo-access', { body: { token }, ua, host })
}

describe('demo access links', () => {
  it('signs in as the demo leader and records the name in Login History', async () => {
    const { token, id } = await links.createAccessLink({ label: 'Jamie', days: 7, createdBy: adminId })
    const res = await signIn(token)
    expect(res.status).toBe(200)
    expect(res.cookie).toBeTruthy()
    const [session] = await testDb.select().from(schema.sessions)
    expect(session).toMatchObject({ userId: leaderId, demoAccessLinkId: id, mfaMethod: 'access_link' })
    // recordLoginEvent is fire-and-forget; give it a moment.
    await new Promise((r) => setTimeout(r, 50))
    const events = await testDb.select().from(schema.loginEvents)
    expect(events.find((e) => e.demoAccessLinkId === id)).toMatchObject({ accessLinkLabel: 'Jamie', method: 'access_link', userId: leaderId })
    const [row] = await testDb.select().from(schema.demoAccessLinks)
    expect(row!.useCount).toBe(1)
  })

  it('refuses an unknown, expired or revoked link', async () => {
    expect((await signIn('x'.repeat(43))).status).toBe(401)
    const past = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
    const expired = await links.createAccessLink({ label: 'Old', days: 7, createdBy: adminId, now: past })
    expect((await signIn(expired.token)).status).toBe(401)
    const revoked = await links.createAccessLink({ label: 'Gone', days: 7, createdBy: adminId })
    await links.revokeAccessLink(revoked.id)
    expect((await signIn(revoked.token)).status).toBe(401)
  })

  it('revoking a link ends the sessions it opened', async () => {
    const { token, id } = await links.createAccessLink({ label: 'Sam', days: 1, createdBy: adminId })
    const res = await signIn(token)
    expect((await call('GET', '/auth/sessions', { cookie: res.cookie! })).status).toBe(200)
    const result = await links.revokeAccessLink(id)
    expect(result).toEqual({ label: 'Sam', sessionsEnded: 1 })
    expect((await call('GET', '/auth/sessions', { cookie: res.cookie! })).status).toBe(401)
  })

  it('two people on one IP and browser keep their own sessions', async () => {
    const a = await links.createAccessLink({ label: 'A', days: 7, createdBy: adminId })
    const b = await links.createAccessLink({ label: 'B', days: 7, createdBy: adminId })
    const ra = await signIn(a.token)
    const rb = await signIn(b.token)
    expect((await call('GET', '/auth/sessions', { cookie: ra.cookie! })).status).toBe(200)
    expect((await call('GET', '/auth/sessions', { cookie: rb.cookie! })).status).toBe(200)
  })

  it('a link session sees and ends only its own link sessions', async () => {
    const a = await links.createAccessLink({ label: 'A', days: 7, createdBy: adminId })
    const b = await links.createAccessLink({ label: 'B', days: 7, createdBy: adminId })
    const ra = await signIn(a.token, 'browser-a')
    const rb = await signIn(b.token, 'browser-b')
    const list = await call('GET', '/auth/sessions', { cookie: ra.cookie! })
    expect((list.body.data as unknown[]).length).toBe(1)
    await call('DELETE', '/auth/sessions', { cookie: ra.cookie! })
    expect((await call('GET', '/auth/sessions', { cookie: rb.cookie! })).status).toBe(200)
  })

  it('a link session cannot change the password or mint an API key', async () => {
    const { token } = await links.createAccessLink({ label: 'Pat', days: 7, createdBy: adminId })
    const res = await signIn(token)
    const pw = await call('POST', '/auth/change-password', { cookie: res.cookie!, body: { newPassword: 'Another-Password-123!', currentPassword: 'x' } })
    expect(pw).toMatchObject({ status: 403, body: { error: 'errors.demo_access.not_allowed' } })
    const key = await call('POST', '/auth/api-keys', { cookie: res.cookie!, body: { name: 'k', scopes: ['rest:full'] } })
    expect(key).toMatchObject({ status: 403, body: { error: 'errors.demo_access.not_allowed' } })
  })

  it('a link session is not trapped by a forced password change', async () => {
    const { token } = await links.createAccessLink({ label: 'Kim', days: 7, createdBy: adminId })
    const { eq } = await import('drizzle-orm')
    await testDb.update(schema.users).set({ mustChangePassword: true }).where(eq(schema.users.id, leaderId))
    try {
      const res = await signIn(token)
      const me = await call('GET', '/auth/sessions', { cookie: res.cookie! })
      expect(me.status).toBe(200)
    } finally {
      await testDb.update(schema.users).set({ mustChangePassword: false }).where(eq(schema.users.id, leaderId))
    }
  })

  it('needs a demo leader, a name and an allowed length', async () => {
    await expect(links.createAccessLink({ label: ' ', days: 7, createdBy: adminId })).rejects.toMatchObject({ code: 'errors.demo_access.label_invalid' })
    await expect(links.createAccessLink({ label: 'X', days: 3, createdBy: adminId })).rejects.toMatchObject({ code: 'errors.demo_access.days_invalid' })
    const { eq } = await import('drizzle-orm')
    await testDb.update(schema.users).set({ oktaId: 'okta-not-demo' }).where(eq(schema.users.id, leaderId))
    try {
      await expect(links.createAccessLink({ label: 'X', days: 7, createdBy: adminId })).rejects.toMatchObject({ code: 'errors.demo_access.no_leader' })
    } finally {
      await testDb.update(schema.users).set({ oktaId: 'demo:leader' }).where(eq(schema.users.id, leaderId))
    }
  })

  it('is off until an admin turns it on: no new links, and no link signs in', async () => {
    const { token } = await links.createAccessLink({ label: 'Ana', days: 7, createdBy: adminId })
    await testDb.delete(schema.systemSettings)
    expect(await links.getAccessLinkSettings()).toEqual({ enabled: false })
    expect(await signIn(token)).toMatchObject({ status: 401, body: { error: 'errors.demo_access.off' } })
    await expect(links.createAccessLink({ label: 'Bo', days: 7, createdBy: adminId })).rejects.toMatchObject({ code: 'errors.demo_access.off' })
  })

  it('turning it off signs out link visitors only, and an admin can turn it back on', async () => {
    const { token } = await links.createAccessLink({ label: 'Ana', days: 7, createdBy: adminId })
    const visitor = await signIn(token)
    const admin = `impactiq_session=${await session.issueSession(adminId)}`
    const path = '/api/admin/demo-data/access-links/settings'
    expect((await call('PUT', path, { cookie: visitor.cookie!, body: { enabled: false } })).status).toBe(403)
    expect((await call('PUT', path, { cookie: admin, body: { enabled: 'no' } })).status).toBe(400)
    expect((await call('PUT', path, { cookie: admin, body: { enabled: false } })).body).toMatchObject({ data: { enabled: false }, meta: { sessionsEnded: 1 } })
    expect((await call('GET', '/auth/sessions', { cookie: visitor.cookie! })).status).toBe(401)
    expect((await call('GET', '/auth/sessions', { cookie: admin })).status).toBe(200)
    expect((await signIn(token)).status).toBe(401)
    expect((await call('PUT', path, { cookie: admin, body: { enabled: true } })).status).toBe(200)
    expect((await signIn(token)).status).toBe(200)
  })

  it('hides website reviewers and their settings where the server does not offer them', async () => {
    const cookie = `impactiq_session=${await session.issueSession(adminId)}`
    await testDb.insert(schema.demoAccessLinks).values({ reviewerId: 'rev-1', label: 'Web', expiresAt: new Date(Date.now() + 86_400_000) })
    const settingsPath = '/api/admin/demo-data/reviewer-access'
    delete process.env['DEMO_REVIEWER_ACCESS']
    expect((await call('GET', '/api/admin/demo-data/access-links', { cookie })).body.data).toEqual([])
    expect((await call('GET', settingsPath, { cookie })).body.data).toBeNull()
    expect((await call('PUT', settingsPath, { cookie, body: { enabled: false, publicKey: '' } })).status).toBe(404)
    process.env['DEMO_REVIEWER_ACCESS'] = 'on'
    try {
      expect((await call('GET', '/api/admin/demo-data/access-links', { cookie })).body.data).toHaveLength(1)
      expect((await call('GET', settingsPath, { cookie })).body.data).toEqual({ enabled: false, publicKey: null })
    } finally {
      delete process.env['DEMO_REVIEWER_ACCESS']
    }
  })

  it('lists links with their state and open sessions', async () => {
    const { token } = await links.createAccessLink({ label: 'Lee', days: 30, createdBy: adminId })
    const signed = await signIn(token)
    expect(signed.body).toEqual({ data: { ok: true }, error: null, meta: {} })
    const [row] = await links.listAccessLinks()
    expect(row).toMatchObject({ label: 'Lee', status: 'active', openSessions: 1, useCount: 1, createdByName: 'Ada' })
    expect(JSON.stringify(row)).not.toContain(token)
  })
})
