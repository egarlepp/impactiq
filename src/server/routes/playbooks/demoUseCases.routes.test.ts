// Use Cases (v1.547.0), against pglite: Playbooks → Build The Script → Use Cases, and the steps inside them.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { asc, eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { DemoUseCase } from '../../../shared/demoUseCases.js'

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
let repId = ''
let actingAs = ''
let vaultId = ''
let shieldId = ''

interface StepRow { id: string; position: number; title: string; useCaseId: string | null }

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

async function stepOrder(productId: string): Promise<string[]> {
  const res = await call<StepRow[]>('GET', `/demo-steps?productId=${productId}`)
  return res.json.data.map((s) => `${s.position}:${s.title}`)
}

async function addStep(title: string, useCaseId: string | null, productId = vaultId) {
  const res = await call<StepRow>('POST', '/demo-steps', { productId, title, durationMinutes: 5, useCaseId })
  expect(res.status).toBe(201)
  return res.json.data
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  const [rep] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'rep@example.com', displayName: 'Rep' }).returning()
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: rep!.id, role: 'contributor' })
  adminId = admin!.id
  repId = rep!.id
  actingAs = adminId
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  const [shield] = await testDb.insert(schema.products).values({ name: 'Acme Shield' }).returning()
  vaultId = vault!.id
  shieldId = shield!.id
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demoStepsRoutes } = await import('./demoSteps.js')
  const { demoUseCasesRoutes } = await import('./demoUseCases.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const isAdmin = actingAs === adminId
    ;(req as unknown as { user: { id: string; email: string; isAppAdmin: boolean } }).user = { id: actingAs, email: isAdmin ? 'admin@example.com' : 'rep@example.com', isAppAdmin: isAdmin }
    next()
  })
  app.use('/api/playbooks', demoUseCasesRoutes)
  app.use('/api/playbooks', demoStepsRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('use cases', () => {
  let ownerId = ''
  let changeId = ''

  it('refuses every route while Demos is off', async () => {
    const { setDemosSettings } = await import('../../services/demos/settings.js')
    await setDemosSettings({ enabled: false })
    for (const [method, path, body] of [
      ['GET', `/demo-use-cases?productId=${vaultId}`, undefined],
      ['GET', '/demo-use-cases/summary', undefined],
      ['POST', '/demo-use-cases', { productId: vaultId, title: 'A use case' }],
      ['POST', '/demo-use-cases/reorder', { productId: vaultId, ids: [crypto.randomUUID()] }],
    ] as const) {
      const res = await call(method, path, body)
      expect(res.status).toBe(409)
      expect(res.json.error).toBe('errors.demos.disabled')
    }
    await setDemosSettings({ enabled: true })
  })

  it('adds a use case goal first, with what it draws on, keeping only items that exist', async () => {
    const [value] = await testDb.insert(schema.demoValueStatements).values({ kind: 'business', statement: 'Nothing waits in a shared inbox.', allProducts: true, approvedAt: new Date() }).returning()
    const [story] = await testDb.insert(schema.demoStories).values({ title: 'No more lost requests', situation: 'Requests were lost.', allProducts: true, approvedAt: new Date() }).returning()
    const [question] = await testDb.insert(schema.demoOpenQuestions).values({ question: 'How would this impact your team?', allProducts: true, approvedAt: new Date() }).returning()
    const [outcome] = await testDb.insert(schema.demoOutcomes).values({ label: 'A workshop', allProducts: true, approvedAt: new Date() }).returning()

    const res = await call<DemoUseCase>('POST', '/demo-use-cases', {
      productId: vaultId, title: '  Every request has an owner ', goal: ' Requests stop getting lost. ', successSignal: 'They ask how routing works.',
      links: {
        outcomeKeys: ['decision', 'evaluation', 'decision'], outcomeIds: [outcome!.id],
        valueIds: [value!.id, crypto.randomUUID(), value!.id], storyIds: [story!.id], questionIds: [question!.id],
      },
    })
    expect(res.status).toBe(201)
    expect(res.json.data).toMatchObject({
      productId: vaultId, position: 0, title: 'Every request has an owner', goal: 'Requests stop getting lost.', successSignal: 'They ask how routing works.',
      outcomeKeys: ['evaluation', 'decision'], outcomeIds: [outcome!.id], valueIds: [value!.id], storyIds: [story!.id], questionIds: [question!.id],
    })
    expect(res.json.data.approval).toMatchObject({ approved: true })
    ownerId = res.json.data.id

    const second = await call<DemoUseCase>('POST', '/demo-use-cases', { productId: vaultId, title: 'Change the process yourself' })
    expect(second.json.data).toMatchObject({ position: 1, goal: '', successSignal: '', outcomeKeys: [], valueIds: [] })
    changeId = second.json.data.id

    const summary = await call<{ productId: string; count: number }[]>('GET', '/demo-use-cases/summary')
    expect(summary.json.data).toEqual([{ productId: vaultId, count: 2 }])
  })

  it('refuses a use case with no name or for a product that is gone', async () => {
    expect((await call('POST', '/demo-use-cases', { productId: vaultId, title: '   ' })).json.error).toBe('errors.demos.use_case_invalid')
    expect((await call('POST', '/demo-use-cases', { productId: vaultId, title: 'x', links: { outcomeKeys: ['not_a_key'] } })).status).toBe(400)
    const gone = await call('POST', '/demo-use-cases', { productId: crypto.randomUUID(), title: 'A use case' })
    expect(gone.status).toBe(404)
    expect(gone.json.error).toBe('errors.demos.product_not_found')
    expect((await call('GET', '/demo-use-cases?productId=nope')).status).toBe(400)
  })

  it('edits only what is sent, and replaces the picks only when links are sent', async () => {
    const before = (await call<DemoUseCase[]>('GET', `/demo-use-cases?productId=${vaultId}`)).json.data[0]!
    const renamed = await call<DemoUseCase>('PATCH', `/demo-use-cases/${ownerId}`, { goal: 'Each request has an owner and a due date.' })
    expect(renamed.json.data).toMatchObject({ title: 'Every request has an owner', goal: 'Each request has an owner and a due date.', valueIds: before.valueIds, storyIds: before.storyIds })
    const cleared = await call<DemoUseCase>('PATCH', `/demo-use-cases/${ownerId}`, { links: { outcomeKeys: ['deep_dive'], valueIds: before.valueIds } })
    expect(cleared.json.data).toMatchObject({ outcomeKeys: ['deep_dive'], outcomeIds: [], valueIds: before.valueIds, storyIds: [], questionIds: [] })
    expect((await call('PATCH', `/demo-use-cases/${crypto.randomUUID()}`, { title: 'x' })).status).toBe(404)
    expect((await call('PATCH', `/demo-use-cases/${ownerId}`, { title: '' })).status).toBe(400)
  })

  it('puts a new step at the end of its use case and keeps the product\'s steps in use case order', async () => {
    await addStep('Change a workflow', changeId)
    await addStep('Set the scene', ownerId)
    await addStep('Loose step', null)
    await addStep('Intake to done', ownerId)
    expect(await stepOrder(vaultId)).toEqual(['0:Set the scene', '1:Intake to done', '2:Change a workflow', '3:Loose step'])
  })

  it('refuses a step for a use case of another product', async () => {
    const other = await call<DemoUseCase>('POST', '/demo-use-cases', { productId: shieldId, title: 'Shield use case' })
    const res = await call('POST', '/demo-steps', { productId: vaultId, title: 'Wrong home', durationMinutes: 5, useCaseId: other.json.data.id })
    expect(res.status).toBe(404)
    const steps = (await call<StepRow[]>('GET', `/demo-steps?productId=${vaultId}`)).json.data
    const moved = await call('PATCH', `/demo-steps/${steps[0]!.id}`, { useCaseId: other.json.data.id })
    expect(moved.status).toBe(404)
    expect(await stepOrder(vaultId)).toHaveLength(4)
  })

  it('moves a step to the end of another use case, or out of every use case', async () => {
    const steps = (await call<StepRow[]>('GET', `/demo-steps?productId=${vaultId}`)).json.data
    const scene = steps.find((s) => s.title === 'Set the scene')!
    const loose = steps.find((s) => s.title === 'Loose step')!
    await call('PATCH', `/demo-steps/${scene.id}`, { useCaseId: changeId })
    expect(await stepOrder(vaultId)).toEqual(['0:Intake to done', '1:Change a workflow', '2:Set the scene', '3:Loose step'])
    await call('PATCH', `/demo-steps/${loose.id}`, { useCaseId: ownerId })
    expect(await stepOrder(vaultId)).toEqual(['0:Intake to done', '1:Loose step', '2:Change a workflow', '3:Set the scene'])
    const out = await call<StepRow>('PATCH', `/demo-steps/${loose.id}`, { useCaseId: null })
    expect(out.json.data.useCaseId).toBeNull()
    expect(await stepOrder(vaultId)).toEqual(['0:Intake to done', '1:Change a workflow', '2:Set the scene', '3:Loose step'])
    // A plain edit leaves the step where it is.
    await call('PATCH', `/demo-steps/${scene.id}`, { title: 'Set the scene again' })
    expect(await stepOrder(vaultId)).toEqual(['0:Intake to done', '1:Change a workflow', '2:Set the scene again', '3:Loose step'])
  })

  it('reorders use cases, moving their steps with them, and refuses a stale list', async () => {
    const res = await call<DemoUseCase[]>('POST', '/demo-use-cases/reorder', { productId: vaultId, ids: [changeId, ownerId] })
    expect(res.status).toBe(200)
    expect(res.json.data.map((u) => `${u.position}:${u.title}`)).toEqual(['0:Change the process yourself', '1:Every request has an owner'])
    expect(await stepOrder(vaultId)).toEqual(['0:Change a workflow', '1:Set the scene again', '2:Intake to done', '3:Loose step'])
    for (const ids of [[changeId], [changeId, changeId], [changeId, crypto.randomUUID()]]) {
      const stale = await call('POST', '/demo-use-cases/reorder', { productId: vaultId, ids })
      expect(stale.status).toBe(409)
      expect(stale.json.error).toBe('errors.demos.reorder_mismatch')
    }
  })

  it('keeps a step order saved by hand grouped by use case', async () => {
    const steps = (await call<StepRow[]>('GET', `/demo-steps?productId=${vaultId}`)).json.data
    const id = (title: string) => steps.find((s) => s.title === title)!.id
    // Asked for: the loose step first and the two use cases interleaved.
    const res = await call('POST', '/demo-steps/reorder', { productId: vaultId, ids: [id('Loose step'), id('Set the scene again'), id('Intake to done'), id('Change a workflow')] })
    expect(res.status).toBe(200)
    expect(await stepOrder(vaultId)).toEqual(['0:Set the scene again', '1:Change a workflow', '2:Intake to done', '3:Loose step'])
  })

  it('does not delete a use case that still has steps, and closes the gap once it can', async () => {
    const held = await call('DELETE', `/demo-use-cases/${changeId}`)
    expect(held.status).toBe(409)
    expect(held.json.error).toBe('errors.demos.use_case_has_steps')
    const steps = (await call<StepRow[]>('GET', `/demo-steps?productId=${vaultId}`)).json.data
    for (const s of steps.filter((x) => x.useCaseId === changeId)) await call('PATCH', `/demo-steps/${s.id}`, { useCaseId: ownerId })
    const gone = await call('DELETE', `/demo-use-cases/${changeId}`)
    expect(gone.status).toBe(200)
    const left = (await call<DemoUseCase[]>('GET', `/demo-use-cases?productId=${vaultId}`)).json.data
    expect(left.map((u) => `${u.position}:${u.title}`)).toEqual(['0:Every request has an owner'])
    expect(await testDb.select().from(schema.demoUseCaseLinks).where(eq(schema.demoUseCaseLinks.useCaseId, changeId))).toHaveLength(0)
    expect((await stepOrder(vaultId)).at(-1)).toBe('3:Loose step')
  })

  it('holds a contributor\'s use case for approval and keeps it from readers outside Playbooks', async () => {
    actingAs = repId
    const mine = await call<DemoUseCase>('POST', '/demo-use-cases', { productId: vaultId, title: 'Onboard a new team member' })
    expect(mine.status).toBe(201)
    expect(mine.json.data.approval).toMatchObject({ approved: false, canEdit: true, canDelete: true })
    expect((await call<DemoUseCase>('PATCH', `/demo-use-cases/${mine.json.data.id}`, { goal: 'Productive on day one.' })).json.data.goal).toBe('Productive on day one.')
    actingAs = adminId
    const { approvedUseCases } = await import('../../services/playbooks/useCases.js')
    expect((await approvedUseCases([vaultId, shieldId])).map((u) => u.title).sort()).toEqual(['Every request has an owner', 'Shield use case'])
  })

  it('keeps the use cases for All products as a list of their own, told in every demo (v1.585.0)', async () => {
    const shared = await call<DemoUseCase>('POST', '/demo-use-cases', { productId: 'all', title: 'Agree the goal' })
    expect(shared.status).toBe(201)
    expect(shared.json.data).toMatchObject({ productId: null, position: 0 })
    const second = await call<DemoUseCase>('POST', '/demo-use-cases', { productId: 'all', title: 'Agree the next step' })
    expect(second.json.data.position).toBe(1)

    // Its steps carry no product, and are always in one of the list's own use cases.
    const step = await call<StepRow & { productId: string | null }>('POST', '/demo-steps', { productId: 'all', title: 'Confirm the goal', durationMinutes: 3, useCaseId: second.json.data.id })
    expect(step.status).toBe(201)
    expect(step.json.data.productId).toBeNull()
    await addStep('Restate it', shared.json.data.id, 'all')
    expect(await stepOrder('all')).toEqual(['0:Restate it', '1:Confirm the goal'])
    expect((await call('POST', '/demo-steps', { productId: 'all', title: 'Loose', durationMinutes: 3, useCaseId: null })).status).toBe(400)
    expect((await call('PATCH', `/demo-steps/${step.json.data.id}`, { useCaseId: null })).status).toBe(400)
    expect((await call('PATCH', `/demo-steps/${step.json.data.id}`, { useCaseId: ownerId })).status).toBe(404)
    expect((await call('POST', '/demo-steps', { productId: vaultId, title: 'Wrong home', durationMinutes: 3, useCaseId: shared.json.data.id })).status).toBe(404)

    // The product pickers count the list under 'all', and a product's own list does not hold it.
    const summary = (await call<{ productId: string; count: number }[]>('GET', '/demo-use-cases/summary')).json.data
    expect(summary.find((r) => r.productId === 'all')?.count).toBe(2)
    expect((await call<{ productId: string; count: number }[]>('GET', '/demo-steps/summary')).json.data.find((r) => r.productId === 'all')?.count).toBe(2)
    expect((await call<DemoUseCase[]>('GET', `/demo-use-cases?productId=${shieldId}`)).json.data.map((u) => u.title)).toEqual(['Shield use case'])
    expect((await call<DemoUseCase[]>('GET', '/demo-use-cases?productId=all')).json.data.map((u) => u.title)).toEqual(['Agree the goal', 'Agree the next step'])

    // Reordering the list moves its steps with it, and leaves every product's steps alone.
    const vaultBefore = await stepOrder(vaultId)
    const reordered = await call<DemoUseCase[]>('POST', '/demo-use-cases/reorder', { productId: 'all', ids: [second.json.data.id, shared.json.data.id] })
    expect(reordered.json.data.map((u) => u.title)).toEqual(['Agree the next step', 'Agree the goal'])
    expect(await stepOrder('all')).toEqual(['0:Confirm the goal', '1:Restate it'])
    expect(await stepOrder(vaultId)).toEqual(vaultBefore)

    // A demo of any product is told them first, then the product's own.
    const { approvedUseCases, planUseCases } = await import('../../services/playbooks/useCases.js')
    expect((await approvedUseCases([shieldId])).map((u) => u.title)).toEqual(['Agree the next step', 'Agree the goal', 'Shield use case'])
    expect((await planUseCases([shieldId])).map((u) => u.productId)).toEqual([null, null, shieldId])
    expect(await approvedUseCases([])).toEqual([])

    for (const s of (await call<StepRow[]>('GET', '/demo-steps?productId=all')).json.data) expect((await call('DELETE', `/demo-steps/${s.id}`)).status).toBe(200)
    expect((await call('DELETE', `/demo-use-cases/${second.json.data.id}`)).status).toBe(200)
    expect((await call<DemoUseCase[]>('GET', '/demo-use-cases?productId=all')).json.data.map((u) => `${u.position}:${u.title}`)).toEqual(['0:Agree the goal'])
    expect((await call('DELETE', `/demo-use-cases/${shared.json.data.id}`)).status).toBe(200)
  })

  it('audits each change, lets a deleted library item drop out, and goes with its product', async () => {
    const actions = (await testDb.select({ action: schema.auditEvents.action }).from(schema.auditEvents)).map((a) => a.action)
    for (const action of ['demo_use_case.create', 'demo_use_case.update', 'demo_use_case.delete', 'demo_use_case.reorder']) expect(actions).toContain(action)

    const before = (await call<DemoUseCase[]>('GET', `/demo-use-cases?productId=${vaultId}`)).json.data[0]!
    expect(before.valueIds).toHaveLength(1)
    await testDb.delete(schema.demoValueStatements).where(eq(schema.demoValueStatements.id, before.valueIds[0]!))
    expect((await call<DemoUseCase[]>('GET', `/demo-use-cases?productId=${vaultId}`)).json.data[0]!.valueIds).toEqual([])

    await testDb.delete(schema.products).where(eq(schema.products.id, vaultId))
    const left = await testDb.select().from(schema.demoUseCases).orderBy(asc(schema.demoUseCases.title))
    expect(left.map((u) => u.title)).toEqual(['Shield use case'])
  })
})
