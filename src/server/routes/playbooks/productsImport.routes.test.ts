// Playbooks → Products → Import from CriteriaIQ (v1.484.0), against pglite with
// CriteriaIQ's answer stubbed.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { testUuid } from '../../../shared/testIds.js'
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

const criteriaIq = vi.hoisted(() => ({ list: vi.fn(), configured: vi.fn(async () => true) }))
vi.mock('../../services/criteriaiq/client.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/criteriaiq/client.js')>('../../services/criteriaiq/client.js')
  return { ...actual, listCriteriaIqSolutions: criteriaIq.list }
})
vi.mock('../../services/criteriaiq/config.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/criteriaiq/config.js')>('../../services/criteriaiq/config.js')
  return { ...actual, isCriteriaIqConfigured: criteriaIq.configured }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let adminId = ''

const SOLUTIONS = [
  { id: testUuid(1), name: 'Acme Vault', solutionType: 'Solution', description: 'Secrets', iconName: 'ShieldCheck', components: [
    { id: testUuid(10), name: 'Cloud', description: 'Hosted' },
    { id: testUuid(11), name: 'On-premises', description: null },
  ] },
  { id: testUuid(2), name: 'Acme Lens', solutionType: null, description: null, iconName: 'not an icon!', components: [] },
]

interface PreviewItem { ref: string; name: string; state: string; productId: string | null; productName: string | null; upToDate: boolean }
interface Counts { created: number; linked: number; updated: number; unchanged: number; missing: number }

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  adminId = admin!.id
  const { productsImportRoutes } = await import('./productsImport.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: adminId, email: 'admin@example.com' }; next() })
  app.use('/api/playbooks', productsImportRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

beforeEach(async () => {
  criteriaIq.list.mockReset()
  criteriaIq.list.mockResolvedValue(SOLUTIONS)
  await testDb.delete(schema.products)
})

describe('Import products from CriteriaIQ', () => {
  it('previews new, matching and linked items without changing anything', async () => {
    const [lens] = await testDb.insert(schema.products).values({ name: 'acme lens' }).returning()
    await testDb.insert(schema.products).values({ name: 'Vault (cloud)', family: 'Acme Vault', moduleLabel: 'Cloud', criteriaiqRef: `component:${testUuid(1)}:${testUuid(10)}` })
    const { status, json } = await call<{ items: PreviewItem[] }>('GET', '/products/criteriaiq-import')
    expect(status).toBe(200)
    const byRef = new Map(json.data.items.map((i) => [i.ref, i]))
    expect(byRef.get(`component:${testUuid(1)}:${testUuid(10)}`)).toMatchObject({ state: 'linked', productName: 'Vault (cloud)', upToDate: true })
    expect(byRef.get(`component:${testUuid(1)}:${testUuid(11)}`)).toMatchObject({ state: 'new', name: 'Acme Vault - On-premises', productId: null })
    expect(byRef.get(`solution:${testUuid(2)}`)).toMatchObject({ state: 'match', productId: lens!.id, upToDate: false })
    expect(await testDb.select().from(schema.products)).toHaveLength(2)
  })

  it('adds new products, links a name match and keeps its name', async () => {
    const [lens] = await testDb.insert(schema.products).values({ name: 'acme lens', icon: 'Eye' }).returning()
    const { status, json } = await call<Counts>('POST', '/products/criteriaiq-import', { refs: [`component:${testUuid(1)}:${testUuid(10)}`, `component:${testUuid(1)}:${testUuid(11)}`, `solution:${testUuid(2)}`, `solution:${testUuid(99)}`] })
    expect(status).toBe(200)
    expect(json.data).toEqual({ created: 2, linked: 1, updated: 0, unchanged: 0, missing: 1 })

    const rows = await testDb.select().from(schema.products)
    expect(rows).toHaveLength(3)
    const cloud = rows.find((r) => r.criteriaiqRef === `component:${testUuid(1)}:${testUuid(10)}`)!
    expect(cloud).toMatchObject({ name: 'Acme Vault - Cloud', family: 'Acme Vault', moduleLabel: 'Cloud', icon: 'ShieldCheck', isActive: true, demoStatus: 'draft' })
    const [linked] = await testDb.select().from(schema.products).where(eq(schema.products.id, lens!.id))
    // The name and the icon the admin chose stay; a bad icon name from CriteriaIQ is dropped.
    expect(linked).toMatchObject({ name: 'acme lens', family: 'Acme Lens', moduleLabel: null, icon: 'Eye', criteriaiqRef: `solution:${testUuid(2)}` })

    const audit = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'product.criteriaiq_import'))
    expect(audit.at(-1)?.meta).toMatchObject({ created: 2, linked: 1 })
  })

  it('importing again adds nothing, and follows a rename in CriteriaIQ', async () => {
    await call('POST', '/products/criteriaiq-import', { refs: [`component:${testUuid(1)}:${testUuid(10)}`, `solution:${testUuid(2)}`] })
    const again = await call<Counts>('POST', '/products/criteriaiq-import', { refs: [`component:${testUuid(1)}:${testUuid(10)}`, `solution:${testUuid(2)}`] })
    expect(again.json.data).toEqual({ created: 0, linked: 0, updated: 0, unchanged: 2, missing: 0 })

    criteriaIq.list.mockResolvedValue([{ ...SOLUTIONS[0]!, name: 'Acme Vault Pro' }, SOLUTIONS[1]!])
    const renamed = await call<Counts>('POST', '/products/criteriaiq-import', { refs: [`component:${testUuid(1)}:${testUuid(10)}`] })
    expect(renamed.json.data).toMatchObject({ created: 0, updated: 1 })
    const rows = await testDb.select().from(schema.products)
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.criteriaiqRef === `component:${testUuid(1)}:${testUuid(10)}`)).toMatchObject({ name: 'Acme Vault - Cloud', family: 'Acme Vault Pro' })
  })

  it('refuses a malformed request and reports a CriteriaIQ failure', async () => {
    expect((await call('POST', '/products/criteriaiq-import', { refs: [] })).status).toBe(400)
    expect((await call('POST', '/products/criteriaiq-import', { refs: [`solution:${testUuid(1)}; drop`] })).json.error).toBe('errors.products.import_invalid')

    const { CriteriaIqError } = await import('../../services/criteriaiq/client.js')
    criteriaIq.list.mockRejectedValue(new CriteriaIqError('errors.criteriaiq.solutions_unsupported', 404))
    const old = await call('GET', '/products/criteriaiq-import')
    expect(old.status).toBe(502)
    expect(old.json.error).toBe('errors.criteriaiq.solutions_unsupported')
    criteriaIq.list.mockRejectedValue(new CriteriaIqError('errors.criteriaiq.not_configured'))
    expect((await call('POST', '/products/criteriaiq-import', { refs: [`solution:${testUuid(2)}`] })).status).toBe(409)
    expect(await testDb.select().from(schema.products)).toHaveLength(0)
  })

  it('says whether CriteriaIQ is connected', async () => {
    expect((await call<{ configured: boolean }>('GET', '/products/criteriaiq-import/status')).json.data).toEqual({ configured: true })
  })
})
