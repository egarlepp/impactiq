// Demos, phase 2 (v1.488.0), against pglite: Playbooks → Demo Content →
// Demo Roles and Pains.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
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
let adminId = ''
let vaultId = ''
let shieldId = ''

interface Role { id: string; label: string; groupLabel: string; goals: string; context: string; frustrations: string }
interface Pain { id: string; label: string; allProducts: boolean; productIds: string[] }

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

async function setDemos(enabled: boolean) {
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled })
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  adminId = admin!.id
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  const [shield] = await testDb.insert(schema.products).values({ name: 'Acme Shield' }).returning()
  vaultId = vault!.id
  shieldId = shield!.id
  const { demoRolesRoutes } = await import('./demoRoles.js')
  const { demoPainsRoutes } = await import('./demoPains.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: adminId, email: 'admin@example.com' }; next() })
  app.use('/api/playbooks', demoRolesRoutes)
  app.use('/api/playbooks', demoPainsRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('demo roles and pains while Demos is off', () => {
  it('refuses every route', async () => {
    await setDemos(false)
    for (const [method, path, body] of [
      ['GET', '/demo-roles', undefined],
      ['POST', '/demo-roles', { label: 'CISO' }],
      ['PATCH', `/demo-roles/${crypto.randomUUID()}`, { label: 'CISO' }],
      ['DELETE', `/demo-roles/${crypto.randomUUID()}`, undefined],
      ['GET', '/demo-pains', undefined],
      ['POST', '/demo-pains', { label: 'Slow restores' }],
      ['PATCH', `/demo-pains/${crypto.randomUUID()}`, { label: 'Slow restores' }],
      ['DELETE', `/demo-pains/${crypto.randomUUID()}`, undefined],
    ] as const) {
      const res = await call(method, path, body)
      expect([method, path, res.status, res.json.error]).toEqual([method, path, 409, 'errors.demos.disabled'])
    }
    await setDemos(true)
  })
})

describe('demo roles', () => {
  let cisoId = ''

  it('starts every install with the base library personas, approved and with a profile (v1.540.0)', async () => {
    const { DEMO_BASE_PERSONAS } = await import('../../services/demos/basePersonas.js')
    const list = (await call<Role[]>('GET', '/demo-roles')).json.data
    expect(list.map((r) => r.label).sort()).toEqual(DEMO_BASE_PERSONAS.map((p) => p.label).sort())
    for (const r of list) expect([r.goals, r.context, r.frustrations].every((t) => t.trim() !== '')).toBe(true)
    expect((await testDb.select().from(schema.demoRoles)).every((r) => r.approvedAt !== null)).toBe(true)
    // The rest of these tests start from an empty list.
    await testDb.delete(schema.demoRoles)
  })

  it('adds roles, trimmed, with an optional heading', async () => {
    const ciso = await call<Role>('POST', '/demo-roles', { label: '  CISO ', groupLabel: ' Security ' })
    expect(ciso.status).toBe(201)
    expect(ciso.json.data).toMatchObject({ label: 'CISO', groupLabel: 'Security' })
    cisoId = ciso.json.data.id
    const buyer = await call<Role>('POST', '/demo-roles', { label: 'Procurement lead', goals: ' A fair price ' })
    expect(buyer.json.data).toMatchObject({ groupLabel: '', goals: 'A fair price', context: '', frustrations: '' })
    expect((await call<Role[]>('GET', '/demo-roles')).json.data).toHaveLength(2)
  })

  it('refuses a blank, over-long or repeated role', async () => {
    expect((await call('POST', '/demo-roles', { label: '   ' })).json.error).toBe('errors.demos.role_invalid')
    expect((await call('POST', '/demo-roles', { label: 'x'.repeat(201) })).status).toBe(400)
    expect((await call('POST', '/demo-roles', { label: 'Long', frustrations: 'x'.repeat(2001) })).status).toBe(400)
    const again = await call('POST', '/demo-roles', { label: 'ciso' })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.role_duplicate'])
  })

  it('edits only the fields sent and keeps labels apart', async () => {
    const moved = await call<Role>('PATCH', `/demo-roles/${cisoId}`, { groupLabel: 'Leadership' })
    expect(moved.json.data).toMatchObject({ label: 'CISO', groupLabel: 'Leadership' })
    // The persona profile (v1.540.0) is edited field by field too.
    const profiled = await call<Role>('PATCH', `/demo-roles/${cisoId}`, { goals: 'Pass the audit', context: 'Reports to the board', frustrations: 'Vague answers' })
    expect(profiled.json.data).toMatchObject({ label: 'CISO', groupLabel: 'Leadership', goals: 'Pass the audit', context: 'Reports to the board', frustrations: 'Vague answers' })
    expect((await call<Role>('PATCH', `/demo-roles/${cisoId}`, { context: '' })).json.data).toMatchObject({ goals: 'Pass the audit', context: '', frustrations: 'Vague answers' })
    expect((await call('PATCH', `/demo-roles/${cisoId}`, { label: 'CISO' })).status).toBe(200)
    expect((await call('PATCH', `/demo-roles/${cisoId}`, { label: 'procurement LEAD' })).status).toBe(409)
    expect((await call('PATCH', `/demo-roles/${crypto.randomUUID()}`, { label: 'Nobody' })).status).toBe(404)
  })

  it('deletes a role', async () => {
    expect((await call('DELETE', `/demo-roles/${cisoId}`)).status).toBe(200)
    expect((await call('DELETE', `/demo-roles/${cisoId}`)).status).toBe(404)
  })
})

describe('pains', () => {
  let slowId = ''

  it('adds pains for every product or for named ones', async () => {
    const general = await call<Pain>('POST', '/demo-pains', { label: ' Too many tools ' })
    expect(general.status).toBe(201)
    expect(general.json.data).toMatchObject({ label: 'Too many tools', allProducts: true, productIds: [] })
    const slow = await call<Pain>('POST', '/demo-pains', { label: 'Slow restores', allProducts: false, productIds: [shieldId, shieldId] })
    expect(slow.json.data).toMatchObject({ allProducts: false, productIds: [shieldId] })
    slowId = slow.json.data.id
    expect((await call<Pain[]>('GET', '/demo-pains')).json.data.map((p) => p.label)).toEqual(['Slow restores', 'Too many tools'])
  })

  it('refuses a pain that is blank, repeated, for no product or for a missing product', async () => {
    expect((await call('POST', '/demo-pains', { label: '' })).json.error).toBe('errors.demos.pain_invalid')
    expect((await call('POST', '/demo-pains', { label: 'Nowhere', allProducts: false })).json.error).toBe('errors.demos.pain_invalid')
    const missing = await call('POST', '/demo-pains', { label: 'Ghost', allProducts: false, productIds: [crypto.randomUUID()] })
    expect([missing.status, missing.json.error]).toEqual([404, 'errors.demos.product_not_found'])
    const again = await call('POST', '/demo-pains', { label: 'SLOW RESTORES' })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.pain_duplicate'])
  })

  it('edits the label and the products separately', async () => {
    const renamed = await call<Pain>('PATCH', `/demo-pains/${slowId}`, { label: 'Restores take days' })
    expect(renamed.json.data).toMatchObject({ label: 'Restores take days', allProducts: false, productIds: [shieldId] })
    const both = await call<Pain>('PATCH', `/demo-pains/${slowId}`, { scope: { allProducts: false, productIds: [vaultId, shieldId] } })
    expect([...both.json.data.productIds].sort()).toEqual([vaultId, shieldId].sort())
    expect((await call('PATCH', `/demo-pains/${slowId}`, { scope: { allProducts: false, productIds: [] } })).status).toBe(400)
    const only = await call<Pain>('PATCH', `/demo-pains/${slowId}`, { scope: { allProducts: false, productIds: [shieldId] } })
    expect(only.json.data.productIds).toEqual([shieldId])
  })

  it('keeps a pain whose product is deleted, for no product, and audits each change', async () => {
    await testDb.delete(schema.products).where(eq(schema.products.id, shieldId))
    const list = await call<Pain[]>('GET', '/demo-pains')
    expect(list.json.data.find((p) => p.id === slowId)).toMatchObject({ allProducts: false, productIds: [] })
    expect((await call('DELETE', `/demo-pains/${slowId}`)).status).toBe(200)
    const actions = (await testDb.select({ action: schema.auditEvents.action }).from(schema.auditEvents)).map((r) => r.action)
    for (const a of ['demo_role.create', 'demo_role.update', 'demo_role.delete', 'demo_pain.create', 'demo_pain.update', 'demo_pain.delete']) {
      expect(actions).toContain(a)
    }
  })
})
