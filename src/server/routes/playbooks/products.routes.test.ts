// Demos, phase 1 (v1.483.0), against pglite: the on/off switch, and the demo
// fields, status and review stamp on Playbooks → Products.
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
vi.mock('../../middleware/playbooks.js', () => {
  const pass = (_req: unknown, _res: unknown, next: () => void) => next()
  return { requirePlaybooks: pass }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let adminId = ''

interface ProductRow {
  id: string; name: string; tagline: string; family: string | null; moduleLabel: string | null; closingQuestion: string
  resonatedOptions: string[]; icon: string | null; iconColor: string | null; demoStatus: string
  demoReviewedAt: string | null; demoReviewedBy: string | null; isActive: boolean
}

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  // Products live under /api/playbooks (v1.562.0); the Demos switch stays under /api/admin.
  const prefix = path.startsWith('/demos/') ? '/api/admin' : '/api/playbooks'
  const res = await fetch(`${base}${prefix}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

async function auditActions(): Promise<string[]> {
  const rows = await testDb.select({ action: schema.auditEvents.action }).from(schema.auditEvents)
  return rows.map((r) => r.action)
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  adminId = admin!.id
  const { productsRoutes } = await import('./products.js')
  const { demosAdminRoutes } = await import('../admin/demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: adminId, email: 'admin@example.com' }; next() })
  app.use('/api/playbooks', productsRoutes)
  app.use('/api/admin', demosAdminRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('Demos on/off switch', () => {
  it('is off until an App Admin turns it on, and the change is audited', async () => {
    expect((await call<{ enabled: boolean }>('GET', '/demos/settings')).json.data).toEqual({ enabled: false, transcriptWarnMb: 1024 })
    const on = await call<{ enabled: boolean }>('PUT', '/demos/settings', { enabled: true })
    expect(on.status).toBe(200)
    expect(on.json.data).toEqual({ enabled: true, transcriptWarnMb: 1024 })
    const warn = await call<{ enabled: boolean }>('PUT', '/demos/settings', { transcriptWarnMb: 2048 })
    expect(warn.json.data).toEqual({ enabled: true, transcriptWarnMb: 2048 })
    expect((await call<{ enabled: boolean }>('GET', '/demos/settings')).json.data).toEqual({ enabled: true, transcriptWarnMb: 2048 })
    expect(await auditActions()).toContain('demos.settings.update')
  })

  it('refuses a body that does not say on or off', async () => {
    const res = await call('PUT', '/demos/settings', { enabled: 'yes' })
    expect(res.status).toBe(400)
    expect(res.json.error).toBe('errors.demos.settings_invalid')
    expect((await call('PUT', '/demos/settings', {})).status).toBe(400)
    expect((await call('PUT', '/demos/settings', { transcriptWarnMb: 0 })).status).toBe(400)
  })
})

describe('demo fields on products', () => {
  it('a new product starts as a demo draft with empty demo fields', async () => {
    const res = await call<ProductRow>('POST', '/products', { name: 'Acme Vault' })
    expect(res.status).toBe(201)
    expect(res.json.data).toMatchObject({
      name: 'Acme Vault', demoStatus: 'draft', tagline: '', family: null, moduleLabel: null, closingQuestion: '',
      resonatedOptions: [], icon: null, iconColor: null, demoReviewedAt: null, isActive: true,
    })
  })

  it('saves the demo fields, cleaning the resonated list and blank names', async () => {
    const created = await call<ProductRow>('POST', '/products', {
      name: 'Acme Vault Cloud', tagline: '  Secrets, kept  ', family: 'Acme Vault', moduleLabel: '  ',
      closingQuestion: 'What would you want to see next?',
      resonatedOptions: [' Fast setup ', '', 'fast setup', 'Reports'],
      icon: 'ShieldCheck', iconColor: '#4F46E5',
    })
    expect(created.status).toBe(201)
    expect(created.json.data).toMatchObject({
      tagline: 'Secrets, kept', family: 'Acme Vault', moduleLabel: null,
      resonatedOptions: ['Fast setup', 'Reports'], icon: 'ShieldCheck', iconColor: '#4f46e5',
    })
  })

  it('an edit that leaves the demo fields out keeps them', async () => {
    const created = await call<ProductRow>('POST', '/products', { name: 'Acme Relay', tagline: 'Moves things', demoStatus: 'published' })
    const id = created.json.data.id
    const edited = await call<ProductRow>('PATCH', `/products/${id}`, { name: 'Acme Relay 2', isActive: false })
    expect(edited.json.data).toMatchObject({ name: 'Acme Relay 2', isActive: false, tagline: 'Moves things', demoStatus: 'published' })
  })

  it('publishes, retires and restores, with an audit row per status change', async () => {
    const created = await call<ProductRow>('POST', '/products', { name: 'Acme Beacon' })
    const id = created.json.data.id
    const before = (await auditActions()).filter((a) => a === 'product.demo_status.update').length
    expect((await call<ProductRow>('PATCH', `/products/${id}`, { demoStatus: 'published' })).json.data.demoStatus).toBe('published')
    expect((await call<ProductRow>('PATCH', `/products/${id}`, { demoStatus: 'retired' })).json.data.demoStatus).toBe('retired')
    expect((await call<ProductRow>('PATCH', `/products/${id}`, { demoStatus: 'draft' })).json.data.demoStatus).toBe('draft')
    // Saving the same status again is not a change.
    await call('PATCH', `/products/${id}`, { demoStatus: 'draft' })
    const after = (await auditActions()).filter((a) => a === 'product.demo_status.update').length
    expect(after - before).toBe(3)
    // The demo status never touches whether the product can be picked on an activity.
    const [row] = await testDb.select().from(schema.products).where(eq(schema.products.id, id))
    expect(row!.isActive).toBe(true)
  })

  it('stamps who reviewed the demo content and when', async () => {
    const created = await call<ProductRow>('POST', '/products', { name: 'Acme Ledger' })
    const id = created.json.data.id
    const res = await call<ProductRow>('PATCH', `/products/${id}`, { markDemoReviewed: true })
    expect(res.status).toBe(200)
    expect(res.json.data.demoReviewedBy).toBe(adminId)
    expect(Date.now() - Date.parse(res.json.data.demoReviewedAt!)).toBeLessThan(60_000)
    expect(await auditActions()).toContain('product.demo_reviewed')
  })

  it('refuses an unknown status, a bad icon name and a bad color', async () => {
    const created = await call<ProductRow>('POST', '/products', { name: 'Acme Gate' })
    const id = created.json.data.id
    expect((await call('PATCH', `/products/${id}`, { demoStatus: 'archived' })).status).toBe(400)
    expect((await call('PATCH', `/products/${id}`, { icon: '<script>' })).status).toBe(400)
    expect((await call('PATCH', `/products/${id}`, { iconColor: 'red' })).status).toBe(400)
  })

  it('answers 404 for a product that does not exist', async () => {
    expect((await call('PATCH', '/products/00000000-0000-4000-8000-000000000000', { name: 'x' })).status).toBe(404)
    expect((await call('PATCH', '/products/not-an-id', { name: 'x' })).status).toBe(404)
  })
})
