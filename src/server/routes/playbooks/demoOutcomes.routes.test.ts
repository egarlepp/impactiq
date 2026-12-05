// Playbooks → Outcomes (v1.537.0), against pglite.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('../../middleware/playbooks.js', async () => {
  const actual = await vi.importActual<typeof import('../../middleware/playbooks.js')>('../../middleware/playbooks.js')
  const pass = (_req: unknown, _res: unknown, next: () => void) => next()
  return { ...actual, requirePlaybooks: pass }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let vaultId = ''
const ids = { admin: '', rep: '' }
type Who = keyof typeof ids

interface Outcome { id: string; label: string; allProducts: boolean; productIds: string[]; approval?: { approved: boolean; canDelete: boolean } }

async function call<T = unknown>(who: Who, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-user': who },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  const [rep] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'rep@example.com', displayName: 'Riley Rep' }).returning()
  ids.admin = admin!.id
  ids.rep = rep!.id
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: rep!.id, role: 'contributor' })
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  vaultId = vault!.id
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demoOutcomesRoutes } = await import('./demoOutcomes.js')
  const { contentApprovalRoutes } = await import('./approval.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const who = String(req.headers['x-test-user']) as Who
    ;(req as unknown as { user: unknown }).user = { id: ids[who], email: `${who}@example.com`, displayName: who, isAppAdmin: who === 'admin' }
    next()
  })
  app.use('/api/playbooks', demoOutcomesRoutes)
  app.use('/api/playbooks', contentApprovalRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('Playbooks → Outcomes', () => {
  let slowId = ''

  it('adds outcomes for every product or for named ones, A to Z', async () => {
    const general = await call<Outcome>('admin', 'POST', '/demo-outcomes', { label: ' Workshop ' })
    expect(general.status).toBe(201)
    expect(general.json.data).toMatchObject({ label: 'Workshop', allProducts: true, productIds: [] })
    expect(general.json.data.approval?.approved).toBe(true)
    const scoped = await call<Outcome>('admin', 'POST', '/demo-outcomes', { label: 'Agreement on success criteria', allProducts: false, productIds: [vaultId] })
    slowId = scoped.json.data.id
    expect(scoped.json.data.productIds).toEqual([vaultId])
    expect((await call<Outcome[]>('admin', 'GET', '/demo-outcomes')).json.data.map((o) => o.label)).toEqual(['Agreement on success criteria', 'Workshop'])
  })

  it('refuses one that is blank, repeated or for no product', async () => {
    expect((await call('admin', 'POST', '/demo-outcomes', { label: '' })).json.error).toBe('errors.demos.outcome_invalid')
    expect((await call('admin', 'POST', '/demo-outcomes', { label: 'Nowhere', allProducts: false })).json.error).toBe('errors.demos.outcome_invalid')
    const again = await call('admin', 'POST', '/demo-outcomes', { label: 'WORKSHOP' })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.outcome_duplicate'])
  })

  it('keeps a contributor\'s outcome unapproved until it is approved, and lets them delete it meanwhile', async () => {
    const mine = await call<Outcome>('rep', 'POST', '/demo-outcomes', { label: 'An introduction to the budget owner' })
    expect(mine.status).toBe(201)
    expect(mine.json.data.approval).toMatchObject({ approved: false, canDelete: true })
    expect((await call('rep', 'POST', `/approval/outcomes/${mine.json.data.id}`, { approved: true })).status).toBe(403)
    expect((await call('admin', 'POST', `/approval/outcomes/${mine.json.data.id}`, { approved: true })).status).toBe(200)
    const second = await call<Outcome>('rep', 'POST', '/demo-outcomes', { label: 'A reference call' })
    expect((await call('rep', 'DELETE', `/demo-outcomes/${second.json.data.id}`)).status).toBe(200)
  })

  it('renames, rescopes and deletes, with an audit row for each change', async () => {
    expect((await call<Outcome>('admin', 'PATCH', `/demo-outcomes/${slowId}`, { label: 'Success criteria agreed' })).json.data.label).toBe('Success criteria agreed')
    expect((await call('admin', 'PATCH', `/demo-outcomes/${slowId}`, { scope: { allProducts: false, productIds: [] } })).status).toBe(400)
    expect((await call('admin', 'DELETE', `/demo-outcomes/${slowId}`)).status).toBe(200)
    const actions = (await testDb.select().from(schema.auditEvents)).map((a) => a.action)
    for (const a of ['demo_outcome.create', 'demo_outcome.update', 'demo_outcome.delete']) expect(actions).toContain(a)
  })
})
