// Reviewer passes (v1.609.0): the signed pass itself, single use, the session
// limit, and what a visitor's session may not change.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('../services/email/rule-sender.js', () => ({ sendByRule: vi.fn(async () => ({ sent: false })) }))

let schema: typeof import('../../../drizzle/schema.js')
let svc: typeof import('../services/demo/reviewerPass.js')
let links: typeof import('../services/demo/accessLinks.js')
let testDb: TestDb
let app: express.Express
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
function makePass(over: Record<string, unknown> = {}, key: KeyObject = privateKey, header: Record<string, unknown> = { alg: 'EdDSA', typ: 'JWT' }) {
  const now = Math.floor(Date.now() / 1000)
  const body = `${b64(header)}.${b64({ aud: 'impactiq', sub: 'rev-1', name: 'Jamie Rivera', iat: now, exp: now + 60, jti: randomUUID(), access_ends: now + 30 * 86400, ...over })}`
  return `${body}.${sign(null, Buffer.from(body), key).toString('base64url')}`
}

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  svc = await import('../services/demo/reviewerPass.js')
  links = await import('../services/demo/accessLinks.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const { DEMO_LEADER_EMAIL } = await import('../services/demo/generator.js')
  await testDb.insert(schema.users).values({ oktaId: 'demo:leader', email: DEMO_LEADER_EMAIL, displayName: 'Lee Leader', authMethod: 'password', passwordHash: 'x' })
  const { authRouter } = await import('./auth.js')
  const { refuseAccessLinkWrites } = await import('../middleware/playbooks.js')
  const { requireAuth } = await import('../middleware/auth.js')
  app = express()
  app.set('trust proxy', true)
  app.use(express.json())
  app.use('/auth', authRouter)
  app.all('/content', requireAuth, refuseAccessLinkWrites, (_req, res) => { res.json({ data: 'ok', error: null, meta: {} }) })
})

beforeEach(async () => {
  await testDb.delete(schema.sessions)
  await testDb.delete(schema.demoAccessLinks)
  await testDb.delete(schema.demoAccessUsedPasses)
  process.env['DEMO_REVIEWER_ACCESS'] = 'on'
  await svc.saveReviewerAccess({ enabled: true, publicKey: publicPem })
})

let hostN = 0
async function call(method: string, path: string, opts: { body?: unknown; cookie?: string } = {}) {
  const server = app.listen(0)
  try {
    const { port } = server.address() as AddressInfo
    hostN += 1
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'test', 'X-Forwarded-For': `10.1.0.${hostN}`, ...(opts.cookie ? { Cookie: opts.cookie } : {}) },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    })
    return { status: res.status, body: await res.json() as { error: string | null }, cookie: /impactiq_session=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')?.[0] }
  } finally { server.close() }
}
const open = (pass: string) => call('POST', '/auth/reviewer-pass', { body: { pass } })

describe('reviewer passes', () => {
  it('opens the demo leader under the reviewer name for 8 hours at most', async () => {
    expect((await open(makePass())).status).toBe(200)
    const [session] = await testDb.select().from(schema.sessions)
    const hours = (session!.expiresAt.getTime() - Date.now()) / 3_600_000
    expect(hours).toBeGreaterThan(7.9)
    expect(hours).toBeLessThanOrEqual(8)
    const [row] = await links.listAccessLinks()
    expect(row).toMatchObject({ source: 'website', label: 'Jamie Rivera', useCount: 1, openSessions: 1 })
    await vi.waitFor(async () => {
      const [event] = await testDb.select().from(schema.loginEvents)
      expect(event).toMatchObject({ accessLinkLabel: 'Jamie Rivera', method: 'access_link' })
    })
  })

  it('ends the session at the end date when that is sooner', async () => {
    const ends = Math.floor(Date.now() / 1000) + 3600
    await open(makePass({ access_ends: ends }))
    const [session] = await testDb.select().from(schema.sessions)
    expect(session!.expiresAt.getTime()).toBe(ends * 1000)
  })

  it('works once, even for two requests at the same time', async () => {
    const pass = makePass()
    const results = await Promise.all([open(pass), open(pass)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 401])
    expect((await open(pass)).body.error).toBe('errors.reviewer_access.invalid')
  })

  it('keeps one row per reviewer and follows their new name and end date', async () => {
    await open(makePass())
    await open(makePass({ name: 'Jamie R.' }))
    const rows = await links.listAccessLinks()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ label: 'Jamie R.', useCount: 2 })
  })

  it('refuses a pass that is forged, for another app, stale, too long, or past its end date', async () => {
    const now = Math.floor(Date.now() / 1000)
    const other = generateKeyPairSync('ed25519').privateKey
    const good = makePass()
    const [h, , s] = good.split('.')
    const bad = [
      makePass({}, other),
      `${h}.${b64({ aud: 'impactiq', sub: 'x', name: 'x', iat: now, exp: now + 60, jti: randomUUID(), access_ends: now + 999 })}.${s}`,
      `${good.split('.').slice(0, 2).join('.')}.`,
      makePass({}, privateKey, { alg: 'none' }),
      makePass({ aud: 'criteriaiq' }),
      makePass({ iat: now - 200, exp: now - 100 }),
      makePass({ iat: now + 100, exp: now + 160 }),
      makePass({ exp: now + 3600 }),
      makePass({ access_ends: now - 1 }),
      makePass({ access_ends: undefined }),
      makePass({ jti: 'short' }),
    ]
    for (const pass of bad) expect((await open(pass)).status).toBe(401)
    expect(await testDb.select().from(schema.sessions)).toHaveLength(0)
  })

  it('refuses every pass while off, and turning it off or changing the key signs reviewers out', async () => {
    const res = await open(makePass())
    expect((await call('GET', '/content', { cookie: res.cookie! })).status).toBe(200)
    expect(await svc.saveReviewerAccess({ enabled: false, publicKey: publicPem })).toEqual({ sessionsEnded: 1 })
    expect((await call('GET', '/content', { cookie: res.cookie! })).status).toBe(401)
    expect((await open(makePass())).status).toBe(401)
    const nextKey = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
    await svc.saveReviewerAccess({ enabled: true, publicKey: publicPem })
    await open(makePass())
    expect(await svc.saveReviewerAccess({ enabled: true, publicKey: nextKey })).toEqual({ sessionsEnded: 1 })
  })

  it('refuses every pass where the server does not offer reviewer access, and a restart signs reviewers out', async () => {
    const { cookie } = await open(makePass())
    expect(await svc.endReviewerSessionsIfNotOffered()).toBe(0)
    for (const value of [undefined, '', 'off', 'true']) {
      if (value === undefined) delete process.env['DEMO_REVIEWER_ACCESS']
      else process.env['DEMO_REVIEWER_ACCESS'] = value
      expect((await open(makePass())).status).toBe(401)
    }
    expect(await svc.endReviewerSessionsIfNotOffered()).toBe(1)
    expect((await call('GET', '/content', { cookie: cookie! })).status).toBe(401)
  })

  it('works whether or not personal access links are turned on', async () => {
    expect(await links.getAccessLinkSettings()).toEqual({ enabled: false })
    const { cookie } = await open(makePass())
    await links.saveAccessLinkSettings({ enabled: false })
    expect((await call('GET', '/content', { cookie: cookie! })).status).toBe(200)
  })

  it('signs a reviewer out without blocking them, since the website decides', async () => {
    await open(makePass())
    const [row] = await links.listAccessLinks()
    expect(await links.revokeAccessLink(row!.id)).toMatchObject({ sessionsEnded: 1 })
    expect((await links.listAccessLinks())[0]).toMatchObject({ status: 'active', openSessions: 0 })
    expect((await open(makePass())).status).toBe(200)
  })

  it('lets a visitor read shared demo content but not change it', async () => {
    const { cookie } = await open(makePass())
    expect((await call('GET', '/content', { cookie: cookie! })).status).toBe(200)
    const write = await call('POST', '/content', { cookie: cookie!, body: {} })
    expect(write).toMatchObject({ status: 403, body: { error: 'errors.demo_access.read_only' } })
  })

  it('takes a public key as PEM or bare base64 and refuses a private or other key', () => {
    const bare = publicPem.replace(/-----[^-]+-----|\s/g, '')
    expect(svc.readPublicKey(bare)).toEqual({ ok: true, pem: publicPem.trim() })
    expect(svc.readPublicKey(privateKey.export({ type: 'pkcs8', format: 'pem' }).toString())).toEqual({ ok: false, code: 'errors.reviewer_access.private_key' })
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' }).toString()
    expect(svc.readPublicKey(rsa)).toEqual({ ok: false, code: 'errors.reviewer_access.key_invalid' })
    expect(svc.readPublicKey('hello')).toEqual({ ok: false, code: 'errors.reviewer_access.key_invalid' })
  })
})
