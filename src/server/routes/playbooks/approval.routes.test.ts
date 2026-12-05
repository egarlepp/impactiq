// Playbooks content approval (v1.535.0), against pglite: who starts approved,
// who may edit, delete and approve, and what reaches a demo.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { ContentApproval } from '../../../shared/demoApproval.js'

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
let productId = ''
const ids: Record<'appAdmin' | 'teamAdmin' | 'leader' | 'rep' | 'otherRep', string> = { appAdmin: '', teamAdmin: '', leader: '', rep: '', otherRep: '' }
type Who = keyof typeof ids

interface Item { id: string; position?: number; approval: ContentApproval }

async function call<T = Item>(who: Who, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-user': ids[who] },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

const objection = (question: string) => ({ productId, question, answer: 'An answer.' })

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  const person = async (key: Who, name: string, role: 'contributor' | 'leader' | 'team_admin' | null, isAppAdmin = false) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${key}@example.com`, displayName: name, isAppAdmin }).returning()
    ids[key] = u!.id
    if (role) await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
  }
  await person('appAdmin', 'App Admin', null, true)
  await person('teamAdmin', 'Team Admin', 'team_admin')
  await person('leader', 'Lee Leader', 'leader')
  await person('rep', 'Riley Rep', 'contributor')
  await person('otherRep', 'Other Rep', 'contributor')
  const [product] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  productId = product!.id
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demoObjectionsRoutes } = await import('./demoObjections.js')
  const { demoPainsRoutes } = await import('./demoPains.js')
  const { demoRolesRoutes } = await import('./demoRoles.js')
  const { contentApprovalRoutes } = await import('./approval.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const id = String(req.headers['x-test-user'])
    ;(req as unknown as { user: { id: string; email: string } }).user = { id, email: 'someone@example.com' }
    next()
  })
  for (const r of [demoObjectionsRoutes, demoPainsRoutes, demoRolesRoutes, contentApprovalRoutes]) app.use('/api/playbooks', r)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('who starts approved', () => {
  it('approves what an App Admin, a Team Admin or a Leader adds', async () => {
    for (const who of ['appAdmin', 'teamAdmin', 'leader'] as const) {
      const res = await call(who, 'POST', '/demo-objections', objection(`From ${who}`))
      expect(res.status).toBe(201)
      expect(res.json.data.approval.approved).toBe(true)
      expect(res.json.data.approval.mine).toBe(true)
    }
  })

  it('keeps what a contributor adds unapproved, with their name', async () => {
    const res = await call('rep', 'POST', '/demo-objections', objection('From a rep'))
    expect(res.status).toBe(201)
    expect(res.json.data.approval).toMatchObject({ approved: false, createdByName: 'Riley Rep', mine: true, canEdit: true, canDelete: true, canApprove: false })
    const pain = await call('rep', 'POST', '/demo-pains', { label: 'Too many tools', allProducts: true })
    expect(pain.json.data.approval.approved).toBe(false)
    const role = await call('rep', 'POST', '/demo-roles', { label: 'Buyer', groupLabel: '' })
    expect(role.json.data.approval.approved).toBe(false)
  })

  it('tells each caller what they may do with it', async () => {
    const list = async (who: Who) => (await call<Item[]>(who, 'GET', `/demo-objections?productId=${productId}`)).json.data.find((o) => !o.approval.approved)!.approval
    expect(await list('otherRep')).toMatchObject({ mine: false, canEdit: false, canDelete: false, canApprove: false })
    expect(await list('leader')).toMatchObject({ canEdit: true, canDelete: false, canApprove: true })
    expect(await list('teamAdmin')).toMatchObject({ canEdit: true, canDelete: true, canApprove: true })
    expect(await list('appAdmin')).toMatchObject({ canEdit: true, canDelete: true, canApprove: true })
  })
})

describe('an unapproved item', () => {
  let id = ''
  beforeAll(async () => {
    id = (await call('rep', 'POST', '/demo-objections', objection('Guarded'))).json.data.id
  })

  it('is edited by its creator and by a Leader, not by another contributor', async () => {
    expect((await call('otherRep', 'PATCH', `/demo-objections/${id}`, { answer: 'Changed' })).status).toBe(403)
    expect((await call('rep', 'PATCH', `/demo-objections/${id}`, { answer: 'Mine' })).status).toBe(200)
    expect((await call('leader', 'PATCH', `/demo-objections/${id}`, { answer: 'Tidied' })).status).toBe(200)
  })

  it('is not deleted by another contributor or a Leader', async () => {
    const refused = await call('otherRep', 'DELETE', `/demo-objections/${id}`)
    expect(refused.status).toBe(403)
    expect(refused.json.error).toBe('errors.demos.content_not_yours')
    expect((await call('leader', 'DELETE', `/demo-objections/${id}`)).status).toBe(403)
  })

  it('is deleted by its creator, a Team Admin or an App Admin', async () => {
    expect((await call('rep', 'DELETE', `/demo-objections/${id}`)).status).toBe(200)
    for (const who of ['teamAdmin', 'appAdmin'] as const) {
      const made = (await call('rep', 'POST', '/demo-objections', objection(`For ${who}`))).json.data.id
      expect((await call(who, 'DELETE', `/demo-objections/${made}`)).status).toBe(200)
    }
  })
})

describe('approving', () => {
  it('is refused for a contributor, even on their own item', async () => {
    const id = (await call('rep', 'POST', '/demo-objections', objection('Approve me'))).json.data.id
    const res = await call('rep', 'POST', `/approval/objections/${id}`, { approved: true })
    expect(res.status).toBe(403)
    expect(res.json.error).toBe('errors.demos.content_cannot_approve')
  })

  it('lets a Leader approve, keeps the creator, and opens the item to the usual rules', async () => {
    const id = (await call('rep', 'POST', '/demo-objections', objection('Approve this one'))).json.data.id
    const res = await call<{ id: string; approval: ContentApproval }>('leader', 'POST', `/approval/objections/${id}`, { approved: true })
    expect(res.status).toBe(200)
    expect(res.json.data.approval).toMatchObject({ approved: true, createdByName: 'Riley Rep', approvedByName: 'Lee Leader' })
    const [row] = await testDb.select().from(schema.demoObjections).where(eq(schema.demoObjections.id, id))
    expect(row!.approvedAt).not.toBeNull()
    expect(row!.approvedBy).toBe(ids.leader)
    expect((await call('otherRep', 'PATCH', `/demo-objections/${id}`, { answer: 'Open now' })).status).toBe(200)
  })

  it('sends an item back to User Created', async () => {
    const id = (await call('leader', 'POST', '/demo-objections', objection('Send me back'))).json.data.id
    const res = await call<{ id: string; approval: ContentApproval }>('teamAdmin', 'POST', `/approval/objections/${id}`, { approved: false })
    expect(res.json.data.approval.approved).toBe(false)
    const [row] = await testDb.select().from(schema.demoObjections).where(eq(schema.demoObjections.id, id))
    expect(row!.approvedAt).toBeNull()
    expect(row!.approvedBy).toBeNull()
  })

  it('answers 404 for an unknown kind or item and 400 for a bad body', async () => {
    const id = (await call('rep', 'POST', '/demo-objections', objection('Edge'))).json.data.id
    expect((await call('leader', 'POST', `/approval/doc_sources/${id}`, { approved: true })).status).toBe(404)
    expect((await call('leader', 'POST', `/approval/objections/${crypto.randomUUID()}`, { approved: true })).status).toBe(404)
    expect((await call('leader', 'POST', `/approval/objections/${id}`, {})).status).toBe(400)
  })

  it('works for pains and roles too, and writes an audit row', async () => {
    const pain = (await call('rep', 'POST', '/demo-pains', { label: 'Slow onboarding', allProducts: true })).json.data.id
    expect((await call('appAdmin', 'POST', `/approval/pains/${pain}`, { approved: true })).status).toBe(200)
    const role = (await call('rep', 'POST', '/demo-roles', { label: 'Champion', groupLabel: '' })).json.data.id
    expect((await call('leader', 'POST', `/approval/roles/${role}`, { approved: true })).status).toBe(200)
    const audits = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'demo_content.approve'))
    expect(audits.length).toBeGreaterThanOrEqual(2)
  })
})

describe('rows from before approval existed', () => {
  it('count as approved with no creator', async () => {
    const [row] = await testDb.insert(schema.demoObjections).values({ productId, position: 99, question: 'Old', answer: 'Old answer' }).returning()
    expect(row!.approvedAt).not.toBeNull()
    const list = (await call<Item[]>('rep', 'GET', `/demo-objections?productId=${productId}`)).json.data
    expect(list.find((o) => o.id === row!.id)!.approval).toMatchObject({ approved: true, createdByName: null, canEdit: true, canDelete: true })
  })
})
