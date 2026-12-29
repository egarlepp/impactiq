// Playbooks → Before You Share (v1.638.0) and what the Green room gets from it, against pglite.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import { BASE_PREP_STEPS, type DemoPrepStep } from '../../../shared/demoPrepSteps.js'
import type { DemoRunView } from '../../../shared/demoRun.js'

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
let gateId = ''
let demoId = ''
const ids = { admin: '', rep: '' }
type Who = keyof typeof ids
const PATH = '/playbooks/demo-prep-steps'

async function call<T = unknown>(who: Who, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-user': who },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}
const list = async () => (await call<DemoPrepStep[]>('admin', 'GET', PATH)).json.data
const run = async (who: Who) => (await call<DemoRunView>(who, 'GET', `/demos/${demoId}/run`)).json.data

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  const person = async (name: string, isAppAdmin: boolean) => (await testDb.insert(schema.users)
    .values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${name}@example.com`, displayName: name, isAppAdmin }).returning())[0]!.id
  ids.admin = await person('admin', true)
  ids.rep = await person('rep', false)
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: ids.rep, role: 'contributor' })
  const [vault, gate] = await testDb.insert(schema.products).values([{ name: 'Acme Vault' }, { name: 'Acme Gate' }]).returning()
  vaultId = vault!.id
  gateId = gate!.id
  const [demo] = await testDb.insert(schema.demos).values({
    userId: ids.rep, teamId: team!.id, title: 'Acme', crmWhatType: 'Opportunity', crmWhatId: '006000000000001', crmWhatName: 'Acme Renewal',
  }).returning()
  demoId = demo!.id
  await testDb.insert(schema.demoProducts).values({ demoId, productId: vaultId, position: 0 })
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demoPrepStepsRoutes } = await import('./demoPrepSteps.js')
  const { contentApprovalRoutes } = await import('./approval.js')
  const { demoRunRouter } = await import('../demoRun.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const who = String(req.headers['x-test-user']) as Who
    ;(req as unknown as { user: unknown }).user = { id: ids[who], email: `${who}@example.com`, displayName: who, isAppAdmin: who === 'admin' }
    next()
  })
  app.use('/api/playbooks', demoPrepStepsRoutes)
  app.use('/api/playbooks', contentApprovalRoutes)
  app.use('/api/demos/:id/run', demoRunRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('Playbooks → Before You Share', () => {
  it('starts every install with the base steps, approved, for every demo, in order', async () => {
    const all = await list()
    expect(all.map((s) => s.key)).toEqual([...BASE_PREP_STEPS])
    expect(all.every((s) => s.label === null && s.allProducts && s.approval?.approved)).toBe(true)
  })

  it('adds a step at the end, and refuses an empty one, a repeat and a scope with no product', async () => {
    const added = await call<DemoPrepStep>('admin', 'POST', PATH, { label: ' Reset the vault ', allProducts: false, productIds: [vaultId] })
    expect(added.status).toBe(201)
    expect(added.json.data).toMatchObject({ label: 'Reset the vault', productIds: [vaultId], position: 3 })
    expect((await call('admin', 'POST', PATH, { label: ' ', allProducts: true, productIds: [] })).json.error).toBe('errors.demos.prep_step_invalid')
    expect((await call('admin', 'POST', PATH, { label: 'Other', allProducts: false, productIds: [] })).json.error).toBe('errors.demos.prep_step_invalid')
    const again = await call('admin', 'POST', PATH, { label: 'RESET THE VAULT', allProducts: true, productIds: [] })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.prep_step_duplicate'])
  })

  it('rewords a base step and brings its original text back; an added step needs its text', async () => {
    const [first] = await list()
    expect((await call<DemoPrepStep>('admin', 'PATCH', `${PATH}/${first!.id}`, { label: 'Mute chat' })).json.data.label).toBe('Mute chat')
    expect((await call<DemoPrepStep>('admin', 'PATCH', `${PATH}/${first!.id}`, { label: null })).json.data).toMatchObject({ key: 'notifications', label: null })
    const added = (await list()).find((s) => !s.key)!
    expect((await call('admin', 'PATCH', `${PATH}/${added.id}`, { label: null })).status).toBe(400)
  })

  it('reorders the whole list, and refuses a partial one', async () => {
    const order = (await list()).map((s) => s.id).reverse()
    expect((await call<DemoPrepStep[]>('admin', 'PUT', `${PATH}/order`, { ids: order })).json.data.map((s) => s.id)).toEqual(order)
    expect((await call('admin', 'PUT', `${PATH}/order`, { ids: order.slice(1) })).status).toBe(400)
  })

  it('shows a demo the approved steps for its products only', async () => {
    await call('admin', 'POST', PATH, { label: 'Open the gate', allProducts: false, productIds: [gateId] })
    const mine = (await call<DemoPrepStep>('rep', 'POST', PATH, { label: 'Water nearby', allProducts: true, productIds: [] })).json.data
    expect(mine.approval).toMatchObject({ approved: false, canDelete: true })
    const labels = async () => (await run('rep')).checks.map((c) => c.label ?? c.key)
    expect(await labels()).toEqual(['Reset the vault', 'product', 'windows', 'notifications'])
    expect((await run('rep')).checks[0]!.products).toEqual(['Acme Vault'])
    expect((await call('rep', 'POST', `/playbooks/approval/prep_steps/${mine.id}`, { approved: true })).status).toBe(403)
    expect((await call('admin', 'POST', `/playbooks/approval/prep_steps/${mine.id}`, { approved: true })).status).toBe(200)
    expect(await labels()).toContain('Water nearby')
    expect((await call('admin', 'DELETE', `${PATH}/${mine.id}`)).status).toBe(200)
    expect(await labels()).not.toContain('Water nearby')
    const actions = (await testDb.select().from(schema.auditEvents)).map((a) => a.action)
    for (const a of ['demo_prep_step.create', 'demo_prep_step.update', 'demo_prep_step.delete', 'demo_prep_step.reorder']) expect(actions).toContain(a)
  })
})

describe('the CRM record on the run', () => {
  it('goes to the presenter only, and not once the record is deleted', async () => {
    expect((await run('rep')).record).toEqual({ type: 'Opportunity', id: '006000000000001' })
    expect((await run('admin')).record).toBeNull()
    await testDb.update(schema.demos).set({ crmWhatDeleted: true })
    expect((await run('rep')).record).toBeNull()
  })
})
