// Admin → What Changed settings (v1.603.0), against pglite: who may save the
// app-wide and a team's settings, and that out-of-range values are refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import { DEFAULT_WHAT_CHANGED } from '../../../shared/whatChanged.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('../../services/audit/log.js', () => ({ logAudit: async () => {} }))

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/admin${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { whatChangedRoutes } = await import('./whatChanged.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/admin', whatChangedRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

async function makeTeam() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  return team!
}
async function makeUser(isAppAdmin: boolean, teamId?: string, role?: 'contributor' | 'leader' | 'admin') {
  const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: 'A', isAppAdmin }).returning()
  if (teamId && role) await testDb.insert(schema.teamMembers).values({ teamId, userId: u!.id, role })
  return u!
}

interface TeamPayload { custom: boolean; settings: typeof DEFAULT_WHAT_CHANGED; appDefaults: typeof DEFAULT_WHAT_CHANGED }

describe('What Changed settings routes', () => {
  it('only an App Admin saves the app-wide settings', async () => {
    const team = await makeTeam()
    currentUserId = (await makeUser(false, team.id, 'admin')).id
    const refused = await call('PUT', '/what-changed/settings', { ...DEFAULT_WHAT_CHANGED, maxFindings: 9 })
    expect(refused.status).toBe(403)

    currentUserId = (await makeUser(true)).id
    const ok = await call<typeof DEFAULT_WHAT_CHANGED>('PUT', '/what-changed/settings', { ...DEFAULT_WHAT_CHANGED, maxFindings: 9 })
    expect(ok.status).toBe(200)
    const read = await call<typeof DEFAULT_WHAT_CHANGED>('GET', '/what-changed/settings')
    expect(read.json.data.maxFindings).toBe(9)
  })

  it('refuses out-of-range values and names the fields', async () => {
    currentUserId = (await makeUser(true)).id
    const res = await call('PUT', '/what-changed/settings', { ...DEFAULT_WHAT_CHANGED, baselineWeeks: 6, minHistoryWeeks: 7, accountSpikeRatio: 0.3 })
    expect(res.status).toBe(400)
    expect(res.json.error).toBe('errors.what_changed.out_of_range')
    expect(res.json.meta['fields']).toEqual(expect.arrayContaining(['minHistoryWeeks', 'accountSpikeRatio']))
    const missing = await call('PUT', '/what-changed/settings', { baselineWeeks: 8 })
    expect(missing.json.error).toBe('errors.what_changed.invalid')
  })

  it('refuses a seventh check, and keeps cleaned ignored types (v1.604.0)', async () => {
    currentUserId = (await makeUser(true)).id
    const seven = await call('PUT', '/what-changed/settings', { ...DEFAULT_WHAT_CHANGED, checks: { ...DEFAULT_WHAT_CHANGED.checks, logging_lag: true } })
    expect(seven.status).toBe(400)
    expect(seven.json.error).toBe('errors.what_changed.too_many_checks')
    const ok = await call<typeof DEFAULT_WHAT_CHANGED>('PUT', '/what-changed/settings', {
      ...DEFAULT_WHAT_CHANGED,
      checks: { ...DEFAULT_WHAT_CHANGED.checks, sync_failures: false, logging_lag: true },
      ignoredTypes: { activity_type_shift: [' Meeting ', 'MEETING'] },
    })
    expect(ok.status).toBe(200)
    expect(ok.json.data.ignoredTypes).toEqual({ activity_type_shift: ['Meeting'] })
    const read = await call<typeof DEFAULT_WHAT_CHANGED>('GET', '/what-changed/settings')
    expect(read.json.data.checks.logging_lag).toBe(true)
    expect(read.json.meta).toHaveProperty('archiveDays')
  })

  it("a team's admin saves and resets its own settings; a leader can't", async () => {
    const team = await makeTeam()
    currentUserId = (await makeUser(false, team.id, 'leader')).id
    expect((await call('PUT', `/teams/${team.id}/what-changed`, DEFAULT_WHAT_CHANGED)).status).toBe(403)

    currentUserId = (await makeUser(false, team.id, 'admin')).id
    const before = await call<TeamPayload>('GET', `/teams/${team.id}/what-changed`)
    expect(before.json.data.custom).toBe(false)
    const own = { ...DEFAULT_WHAT_CHANGED, checks: { ...DEFAULT_WHAT_CHANGED.checks, sync_failures: false } }
    const saved = await call<TeamPayload>('PUT', `/teams/${team.id}/what-changed`, own)
    expect(saved.json.data.custom).toBe(true)
    expect(saved.json.data.settings.checks.sync_failures).toBe(false)
    const reset = await call<TeamPayload>('DELETE', `/teams/${team.id}/what-changed`)
    expect(reset.json.data.custom).toBe(false)
  })

  it("another team's admin can't touch this team", async () => {
    const team = await makeTeam()
    const other = await makeTeam()
    currentUserId = (await makeUser(false, other.id, 'admin')).id
    expect((await call('GET', `/teams/${team.id}/what-changed`)).status).toBe(403)
  })
})
