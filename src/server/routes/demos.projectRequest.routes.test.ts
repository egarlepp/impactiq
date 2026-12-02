// Demos, phase 5 (v1.514.0), against pglite: a CriteriaIQ project request from
// a demo. Who sees the card, who may send, what CriteriaIQ is sent and with
// which key, that a demo gets one request, and how CriteriaIQ's refusals read.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoSummary } from '../../shared/demoRecord.js'
import type { ProjectRequestOptions, ProjectRequestRef, ProjectRequestView } from '../../shared/demoProjectRequest.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

// The per-person limits are far below what these tests send in one go.
vi.mock('../middleware/rate-limit.js', async () => {
  const actual = await vi.importActual<typeof import('../middleware/rate-limit.js')>('../middleware/rate-limit.js')
  const open = () => (_req: unknown, _res: unknown, next: () => void) => next()
  return { ...actual, rateLimit: open }
})

// CriteriaIQ itself: every call the client makes lands here.
interface Sent { method: string; path: string; key: string; body: Record<string, unknown> | null }
const sent: Sent[] = []
let answer: (call: Sent) => { status: number; body: unknown } = () => ({ status: 500, body: null })
vi.mock('../services/net/safeFetch.js', () => ({
  safeFetch: async (url: URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    const call: Sent = {
      method: init?.method ?? 'GET', path: `${url.pathname}${url.search}`, key: (headers['Authorization'] ?? '').replace('Bearer ', ''),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null,
    }
    sent.push(call)
    const { status, body } = answer(call)
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  },
}))
vi.mock('../services/net/ssrfGuard.js', async () => {
  const actual = await vi.importActual<typeof import('../services/net/ssrfGuard.js')>('../services/net/ssrfGuard.js')
  return { ...actual, assertCriteriaIqUrl: async (raw: string) => new URL(raw) }
})

const BASE = 'https://criteriaiq.example.com'
const OPTIONS = {
  accounts: [{ id: 41, name: 'Initech' }],
  solutions: [
    { id: 7, name: 'Acme Vault', solutionType: 'Platform', description: 'x', components: [] },
    { id: 8, name: 'Acme Relay', solutionType: null },
    { id: 'bad', name: 'Not a solution' },
  ],
}
const BODY = { accountId: 41, solutionIds: [7], startDate: '2027-03-01', endDate: '2027-03-31', topReasons: ' Prove the sync ', compellingEvent: 'Renewal in June' }

let schema: typeof import('../../../drizzle/schema.js')
let config: typeof import('../services/criteriaiq/config.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { rep: '', peer: '', team: '', product: '', demo: '', early: '', sample: '' }

async function call<T = unknown>(as: string, method: string, path: string, body?: unknown) {
  actingAs = as
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

async function user(name: string): Promise<string> {
  const [row] = await testDb.insert(schema.users).values({
    oktaId: `okta-${crypto.randomUUID()}`, email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, displayName: name,
  }).returning()
  return row!.id
}

const demoRow = async (id: string) => (await testDb.select().from(schema.demos).where(eq(schema.demos.id, id)))[0]!
const view = (as: string, demoId: string) => call<ProjectRequestView>(as, 'GET', `/${demoId}/criteriaiq`)

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  config = await import('../services/criteriaiq/config.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const { DEMO_TEAM_SLUG } = await import('../services/demo/ids.js')
  const [team] = await testDb.insert(schema.teams).values({ name: 'Request Team', slug: `request-${crypto.randomUUID()}` }).returning()
  const [sampleTeam] = await testDb.insert(schema.teams).values({ name: 'Sample Team', slug: DEMO_TEAM_SLUG }).returning()
  ids.team = team!.id
  ids.rep = await user('Request Rep')
  ids.peer = await user('Request Peer')
  await testDb.insert(schema.teamMembers).values([
    { teamId: ids.team, userId: ids.rep, role: 'contributor' },
    { teamId: ids.team, userId: ids.peer, role: 'contributor' },
    { teamId: sampleTeam!.id, userId: ids.rep, role: 'contributor' },
  ])
  const [product] = await testDb.insert(schema.products).values({ name: 'Acme Vault - Cloud', demoStatus: 'published', criteriaiqRef: 'component:7:70' }).returning()
  ids.product = product!.id
  await testDb.insert(schema.productTeams).values([{ productId: ids.product, teamId: ids.team }, { productId: ids.product, teamId: sampleTeam!.id }])

  const { setDemosSettings } = await import('../services/demos/settings.js')
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await setDemosSettings({ enabled: true })

  const plan = async (teamId: string, title: string) => {
    const made = await call<DemoSummary>(ids.rep, 'POST', '', { teamId, title, productIds: [ids.product], meetingMinutes: 30 })
    expect(made.status).toBe(201)
    return made.json.data.id
  }
  ids.demo = await plan(ids.team, 'Initech')
  ids.early = await plan(ids.team, 'Not held yet')
  ids.sample = await plan(sampleTeam!.id, 'Sample')
  const review = { outcome: 'landed_well', outcomeSummary: 'They want to try it', nextStep: '', followUps: [] }
  expect((await call(ids.rep, 'PATCH', `/${ids.demo}/review`, review)).status).toBe(200)
  expect((await call(ids.rep, 'PATCH', `/${ids.sample}/review`, review)).status).toBe(200)
})

beforeEach(() => {
  sent.length = 0
  answer = (c) => (c.method === 'GET' ? { status: 200, body: { data: OPTIONS } } : { status: 201, body: { data: { id: 912, status: 'submitted', created: true, url: 'https://elsewhere.example.com/x' } } })
})

describe('a CriteriaIQ project request from a demo', () => {
  it('is hidden and refused until the request key is saved, even with CriteriaIQ connected', async () => {
    expect((await view(ids.rep, ids.demo)).json.data.visible).toBe(false)
    await config.setCriteriaIqConfig({ baseUrl: BASE, apiKey: 'read-key-0001', allowPrivateNetwork: false })
    expect((await view(ids.rep, ids.demo)).json.data.visible).toBe(false)
    const res = await call(ids.rep, 'POST', `/${ids.demo}/criteriaiq`, BODY)
    expect([res.status, res.json.error]).toEqual([409, 'errors.criteriaiq.request_key_missing'])
    expect(sent).toEqual([])
    await config.setCriteriaIqRequestKey('request-key-0002')
    expect((await config.getCriteriaIqConfigSummary()).projectRequests).toEqual({ enabled: true, keyHint: '0002' })
  })

  it('is offered to the owner once the demo has an outcome, and to nobody else', async () => {
    expect((await view(ids.rep, ids.demo)).json.data).toEqual({ visible: true, canRequest: true, blockedReason: null, request: null })
    expect((await view(ids.rep, ids.early)).json.data).toMatchObject({ visible: true, canRequest: false, blockedReason: 'too_early' })
    expect((await view(ids.peer, ids.demo)).json.data.visible).toBe(false)
    expect((await view(ids.rep, ids.sample)).json.data.visible).toBe(false)
    expect((await call(ids.peer, 'GET', `/${ids.demo}/criteriaiq/options`)).status).toBe(403)
    expect((await call(ids.peer, 'POST', `/${ids.demo}/criteriaiq`, BODY)).status).toBe(403)
    const early = await call(ids.rep, 'POST', `/${ids.early}/criteriaiq`, BODY)
    expect([early.status, early.json.error]).toEqual([409, 'errors.demos.project_request_too_early'])
    const sample = await call(ids.rep, 'POST', `/${ids.sample}/criteriaiq`, BODY)
    expect([sample.status, sample.json.error]).toEqual([409, 'errors.demos.project_request_demo_data'])
    expect(sent).toEqual([])
  })

  it('lists CriteriaIQ\'s solutions with the demo\'s own ticked, and accounts only for 2+ characters', async () => {
    const none = await call<ProjectRequestOptions>(ids.rep, 'GET', `/${ids.demo}/criteriaiq/options?account=I`)
    expect(sent.at(-1)).toMatchObject({ method: 'GET', path: '/api/v1/evaluation-requests/options', key: 'request-key-0002' })
    expect(none.json.data.solutions).toEqual([
      { id: 7, name: 'Acme Vault', solutionType: 'Platform', onDemo: true },
      { id: 8, name: 'Acme Relay', solutionType: null, onDemo: false },
    ])
    const found = await call<ProjectRequestOptions>(ids.rep, 'GET', `/${ids.demo}/criteriaiq/options?account=${encodeURIComponent('Ini tech')}`)
    expect(sent.at(-1)!.path).toBe('/api/v1/evaluation-requests/options?account=Ini%20tech')
    expect(found.json.data.accounts).toEqual([{ id: 41, name: 'Initech' }])
  })

  it('refuses a form that is not complete without calling CriteriaIQ', async () => {
    for (const body of [{ ...BODY, solutionIds: [] }, { ...BODY, endDate: '2027-02-01' }, { ...BODY, startDate: '2027-02-30' }, { ...BODY, compellingEvent: '  ' }, { ...BODY, accountId: 'x' }]) {
      const res = await call(ids.rep, 'POST', `/${ids.demo}/criteriaiq`, body)
      expect([res.status, res.json.error]).toEqual([400, 'errors.demos.project_request_invalid'])
    }
    expect(sent).toEqual([])
  })

  it('says what CriteriaIQ refused in ImpactIQ\'s own words and keeps nothing', async () => {
    const cases: [number, unknown, number, string][] = [
      [404, { code: 'requester_not_found', message: 'secret detail' }, 409, 'errors.criteriaiq.request_requester_not_found'],
      [404, { code: 'account_not_found' }, 409, 'errors.criteriaiq.request_account_not_found'],
      [400, { code: 'unknown_solutions', solutionIds: [7] }, 409, 'errors.criteriaiq.request_unknown_solutions'],
      [403, { message: 'API key missing required scope' }, 502, 'errors.criteriaiq.request_scope'],
      [404, { message: 'Not found' }, 502, 'errors.criteriaiq.requests_unsupported'],
      [429, null, 429, 'errors.criteriaiq.request_rate_limited'],
      [401, null, 502, 'errors.criteriaiq.unauthorized'],
      [201, { data: { id: 'nope' } }, 502, 'errors.criteriaiq.bad_response'],
    ]
    for (const [status, body, want, error] of cases) {
      answer = () => ({ status, body })
      const res = await call(ids.rep, 'POST', `/${ids.demo}/criteriaiq`, BODY)
      expect([res.status, res.json.error]).toEqual([want, error])
      expect(JSON.stringify(res.json)).not.toContain('secret detail')
    }
    expect((await demoRow(ids.demo)).criteriaiqRequestId).toBeNull()
  })

  it('files the request under the owner\'s email with the request key and keeps its id', async () => {
    const before = (await demoRow(ids.demo)).updatedAt
    const res = await call<ProjectRequestRef>(ids.rep, 'POST', `/${ids.demo}/criteriaiq`, { ...BODY, solutionIds: [7, 7, 8] })
    expect(res.status).toBe(201)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/api/v1/evaluation-requests', key: 'request-key-0002' })
    expect(sent[0]!.body).toEqual({
      requesterEmail: 'request.rep@example.com', customerId: 41, solutionIds: [7, 8], startDate: '2027-03-01', endDate: '2027-03-31',
      topReasons: 'Prove the sync', compellingEvent: 'Renewal in June', externalRef: `impactiq:demo:${ids.demo}`,
    })
    // The link is built from the saved address, never taken from the answer.
    expect(res.json.data).toMatchObject({ id: 912, url: `${BASE}/project?tab=validation&subtab=evaluation-requests&requestId=912` })
    const row = await demoRow(ids.demo)
    expect(row.criteriaiqRequestId).toBe(912)
    expect(row.updatedAt).toEqual(before)
    const [audit] = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'demo.criteriaiq_request'))
    expect(audit).toMatchObject({ targetId: ids.demo, meta: { requestId: 912, solutions: 3 } })
  })

  it('gives a demo one request, which everyone who can open the demo then sees', async () => {
    const again = await call(ids.rep, 'POST', `/${ids.demo}/criteriaiq`, BODY)
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.project_request_exists'])
    expect(sent).toEqual([])
    for (const who of [ids.rep, ids.peer]) {
      expect((await view(who, ids.demo)).json.data).toMatchObject({ visible: true, canRequest: false, request: { id: 912 } })
    }
    // With the key removed the request stays on the demo.
    await config.setCriteriaIqRequestKey(null)
    expect((await view(ids.peer, ids.demo)).json.data.request?.id).toBe(912)
  })
})
