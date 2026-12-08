// Playbooks (v1.504.0), against pglite: who gets through /api/playbooks.
import { describe, it, expect, beforeAll } from 'vitest'
import { vi } from 'vitest'
import express from 'express'
import { and, eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import { decidePlaybooksAccess } from '../../services/playbooks/access.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { appAdmin: '', teamAdmin: '', leader: '', rep: '', outsider: '' }

async function call<T = unknown>(who: string, method: string, path: string, body?: unknown) {
  actingAs = who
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
  const user = async (name: string, isAppAdmin = false) => {
    const [row] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${name}@example.com`, displayName: name, isAppAdmin }).returning()
    return row!.id
  }
  ids.appAdmin = await user('appadmin', true)
  ids.teamAdmin = await user('teamadmin')
  ids.leader = await user('leader')
  ids.rep = await user('rep')
  ids.outsider = await user('outsider')
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  await testDb.insert(schema.teamMembers).values([
    { teamId: team!.id, userId: ids.teamAdmin, role: 'admin' },
    { teamId: team!.id, userId: ids.leader, role: 'leader' },
    { teamId: team!.id, userId: ids.rep, role: 'contributor' },
  ])
  await testDb.insert(schema.products).values([{ name: 'Acme Vault' }, { name: 'Acme Shield' }])
  const { playbooksRouter } = await import('./index.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/playbooks', playbooksRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await setDemos(true)
})

const READS = ['/products', '/demo-steps/summary', '/demo-discovery-questions/summary', '/demo-objections/summary', '/demo-competitor-cards/summary', '/demo-rescue-answers', '/demo-roles', '/demo-pains']

describe('decidePlaybooksAccess', () => {
  it('gives the page to App Admins, team admins and granted roles only', () => {
    expect(decidePlaybooksAccess({ isAppAdmin: true, roles: [], grantedRoles: [] })).toBe(true)
    expect(decidePlaybooksAccess({ isAppAdmin: false, roles: ['admin'], grantedRoles: [] })).toBe(true)
    expect(decidePlaybooksAccess({ isAppAdmin: false, roles: ['leader', 'contributor'], grantedRoles: ['leader'] })).toBe(true)
    expect(decidePlaybooksAccess({ isAppAdmin: false, roles: ['contributor'], grantedRoles: ['leader'] })).toBe(false)
    expect(decidePlaybooksAccess({ isAppAdmin: false, roles: ['team_admin'], grantedRoles: [] })).toBe(false)
  })
})

describe('/api/playbooks', () => {
  it('gives Leaders the page by default (v1.535.0: they approve content)', async () => {
    for (const path of READS) expect([path, (await call(ids.leader, 'GET', path)).status]).toEqual([path, 200])
  })

  it('turns away everyone without the page key, on every route', async () => {
    for (const who of [ids.rep, ids.outsider]) {
      for (const path of READS) {
        const res = await call(who, 'GET', path)
        expect([path, res.status, res.json.error]).toEqual([path, 403, 'errors.forbidden'])
      }
      expect((await call(who, 'POST', '/demo-roles', { label: 'CISO' })).status).toBe(403)
      expect((await call(who, 'POST', '/demo-pains', { label: 'Audit findings', allProducts: true })).status).toBe(403)
    }
  })

  it('lets App Admins and team admins in without a grant', async () => {
    for (const who of [ids.appAdmin, ids.teamAdmin]) {
      for (const path of READS) expect([path, (await call(who, 'GET', path)).status]).toEqual([path, 200])
    }
  })

  it('lets a granted role read and write, and stops again when the grant is removed', async () => {
    await testDb.insert(schema.rolePermissions).values({ role: 'contributor', pageKey: 'playbooks', hasAccess: true })
    const products = await call<{ id: string; name: string; demoStatus: string; isActive: boolean }[]>(ids.rep, 'GET', '/products')
    expect(products.status).toBe(200)
    expect(products.json.data.map((p) => p.name)).toEqual(['Acme Shield', 'Acme Vault'])
    expect(Object.keys(products.json.data[0]!).sort()).toEqual(['demoStatus', 'id', 'isActive', 'name'])
    const made = await call<{ id: string }>(ids.rep, 'POST', '/demo-roles', { label: 'Security architect' })
    expect(made.status).toBe(201)
    // A grant that is switched off counts as no grant.
    await testDb.update(schema.rolePermissions).set({ hasAccess: false }).where(eq(schema.rolePermissions.pageKey, 'playbooks'))
    expect((await call(ids.rep, 'GET', '/demo-roles')).status).toBe(403)
    expect((await call(ids.rep, 'DELETE', `/demo-roles/${made.json.data.id}`)).status).toBe(403)
  })

  it('refuses everyone while Demos is off', async () => {
    await setDemos(false)
    try {
      for (const path of READS) {
        const res = await call(ids.appAdmin, 'GET', path)
        expect([path, res.status, res.json.error]).toEqual([path, 409, 'errors.demos.disabled'])
      }
    } finally {
      await setDemos(true)
    }
  })

  // v1.562.0: Products moved here from Admin → Workplace. Same page key, but
  // not behind the Demos switch, since the Log Activity form uses products too.
  it('lets page-key holders manage products, with Demos on or off', async () => {
    // The test above switched every grant off; Leaders hold the key by default.
    await testDb.update(schema.rolePermissions).set({ hasAccess: true }).where(and(eq(schema.rolePermissions.role, 'leader'), eq(schema.rolePermissions.pageKey, 'playbooks')))
    await setDemos(false)
    try {
      const made = await call<{ id: string; name: string }>(ids.leader, 'POST', '/products', { name: 'Acme Relay' })
      expect(made.status).toBe(201)
      const list = await call<{ id: string; name: string; teamIds: string[] }[]>(ids.appAdmin, 'GET', '/products/catalog')
      expect(list.status).toBe(200)
      expect(list.json.data.map((p) => p.name)).toContain('Acme Relay')
      expect((await call(ids.teamAdmin, 'PATCH', `/products/${made.json.data.id}`, { name: 'Acme Relay 2' })).status).toBe(200)
      for (const who of [ids.rep, ids.outsider]) {
        expect((await call(who, 'GET', '/products/catalog')).status).toBe(403)
        expect((await call(who, 'POST', '/products', { name: 'Nope' })).status).toBe(403)
        expect((await call(who, 'DELETE', `/products/${made.json.data.id}`)).status).toBe(403)
        expect((await call(who, 'GET', '/products/criteriaiq-import/status')).status).toBe(403)
      }
      expect((await call(ids.leader, 'DELETE', `/products/${made.json.data.id}`)).status).toBe(200)
    } finally {
      await setDemos(true)
    }
  })
})
