// Demos, phase 2 (v1.485.0), against pglite: Playbooks → Demo Content → Demo Steps.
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

interface StepRow {
  id: string; productId: string; position: number; title: string; durationMinutes: number; optional: boolean; role: string
  talkTrack: string[]; doSteps: { action: string; nav: string; tip: string }[]; keyPoints: string[]; why: string; checkIn: string
  icon: string | null; iconColor: string | null; updatedBy: string | null
}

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

async function titles(productId: string): Promise<string[]> {
  const res = await call<StepRow[]>('GET', `/demo-steps?productId=${productId}`)
  return res.json.data.map((s) => `${s.position}:${s.title}`)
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
  const { demoStepsRoutes } = await import('./demoSteps.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: adminId, email: 'admin@example.com' }; next() })
  app.use('/api/playbooks', demoStepsRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('demo steps while Demos is off', () => {
  it('refuses every route', async () => {
    await setDemos(false)
    for (const [method, path, body] of [
      ['GET', `/demo-steps?productId=${vaultId}`, undefined],
      ['GET', '/demo-steps/summary', undefined],
      ['POST', '/demo-steps', { productId: vaultId, title: 'Opening', durationMinutes: 3 }],
      ['POST', '/demo-steps/reorder', { productId: vaultId, ids: [crypto.randomUUID()] }],
    ] as const) {
      const res = await call(method, path, body)
      expect(res.status).toBe(409)
      expect(res.json.error).toBe('errors.demos.disabled')
    }
  })
})

describe('demo steps', () => {
  let openingId = ''
  let policiesId = ''
  let reportsId = ''

  it('adds steps to the end of a product, cleaned up', async () => {
    await setDemos(true)
    const opening = await call<StepRow>('POST', '/demo-steps', {
      productId: vaultId, title: '  Set the scene ', durationMinutes: 3, role: 'opening',
      talkTrack: [' Every team keeps secrets somewhere. ', '   '],
      doSteps: [{ action: ' Open the dashboard ', nav: 'Home', tip: '' }, { action: '', nav: 'ignored', tip: '' }],
      keyPoints: ['One place for every secret', ''],
      why: ' Frames the problem ', checkIn: 'Does that match what you see today?',
      icon: 'ShieldCheck', iconColor: '#AABBCC',
    })
    expect(opening.status).toBe(201)
    expect(opening.json.data).toMatchObject({
      position: 0, title: 'Set the scene', durationMinutes: 3, optional: false, role: 'opening',
      talkTrack: ['Every team keeps secrets somewhere.'],
      doSteps: [{ action: 'Open the dashboard', nav: 'Home', tip: '' }],
      keyPoints: ['One place for every secret'],
      why: 'Frames the problem', icon: 'ShieldCheck', iconColor: '#aabbcc', updatedBy: adminId,
    })
    openingId = opening.json.data.id
    const policies = await call<StepRow>('POST', '/demo-steps', { productId: vaultId, title: 'Policies', durationMinutes: 10 })
    const reports = await call<StepRow>('POST', '/demo-steps', { productId: vaultId, title: 'Reports', durationMinutes: 8, optional: true })
    policiesId = policies.json.data.id
    reportsId = reports.json.data.id
    expect(policies.json.data).toMatchObject({ position: 1, role: 'core', talkTrack: [], doSteps: [], keyPoints: [], why: '', checkIn: '', icon: null })
    expect(await titles(vaultId)).toEqual(['0:Set the scene', '1:Policies', '2:Reports'])
    await call('POST', '/demo-steps', { productId: shieldId, title: 'Shield tour', durationMinutes: 12 })
    expect(await titles(shieldId)).toEqual(['0:Shield tour'])
  })

  it('refuses a step that is not valid or belongs to no product', async () => {
    for (const body of [
      { productId: vaultId, title: '', durationMinutes: 5 },
      { productId: vaultId, title: 'Too long', durationMinutes: 121 },
      { productId: vaultId, title: 'Bad role', durationMinutes: 5, role: 'intro' },
      { productId: vaultId, title: 'Bad color', durationMinutes: 5, iconColor: 'red' },
      { productId: 'nope', title: 'No product', durationMinutes: 5 },
    ]) {
      const res = await call('POST', '/demo-steps', body)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('errors.demos.step_invalid')
    }
    const missing = await call('POST', '/demo-steps', { productId: crypto.randomUUID(), title: 'Orphan', durationMinutes: 5 })
    expect(missing.status).toBe(404)
    expect(missing.json.error).toBe('errors.demos.product_not_found')
    expect((await call('GET', '/demo-steps')).status).toBe(400)
  })

  it('edits only the fields sent', async () => {
    const res = await call<StepRow>('PATCH', `/demo-steps/${policiesId}`, { durationMinutes: 12, keyPoints: ['Least privilege by default'] })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({ title: 'Policies', durationMinutes: 12, keyPoints: ['Least privilege by default'], position: 1 })
    expect((await call('PATCH', `/demo-steps/${policiesId}`, { durationMinutes: -1 })).status).toBe(400)
    expect((await call('PATCH', `/demo-steps/${crypto.randomUUID()}`, { title: 'Ghost' })).status).toBe(404)
    expect((await call('PATCH', '/demo-steps/not-an-id', { title: 'Ghost' })).status).toBe(404)
  })

  it('counts steps and minutes per product', async () => {
    const res = await call<{ productId: string; count: number; totalMinutes: number }[]>('GET', '/demo-steps/summary')
    const byId = new Map(res.json.data.map((r) => [r.productId, r]))
    expect(byId.get(vaultId)).toEqual({ productId: vaultId, count: 3, totalMinutes: 23 })
    expect(byId.get(shieldId)).toEqual({ productId: shieldId, count: 1, totalMinutes: 12 })
  })

  it('reorders one product\'s steps, and refuses a list that is not exactly its steps', async () => {
    const res = await call<StepRow[]>('POST', '/demo-steps/reorder', { productId: vaultId, ids: [openingId, reportsId, policiesId] })
    expect(res.status).toBe(200)
    expect(res.json.data.map((s) => s.title)).toEqual(['Set the scene', 'Reports', 'Policies'])
    for (const ids of [
      [openingId, reportsId],
      [openingId, reportsId, reportsId],
      [openingId, reportsId, crypto.randomUUID()],
    ]) {
      const bad = await call('POST', '/demo-steps/reorder', { productId: vaultId, ids })
      expect(bad.status).toBe(409)
      expect(bad.json.error).toBe('errors.demos.reorder_mismatch')
    }
    expect(await titles(vaultId)).toEqual(['0:Set the scene', '1:Reports', '2:Policies'])
    expect(await titles(shieldId)).toEqual(['0:Shield tour'])
  })

  it('deletes a step and closes the gap', async () => {
    const res = await call('DELETE', `/demo-steps/${reportsId}`)
    expect(res.status).toBe(200)
    expect(await titles(vaultId)).toEqual(['0:Set the scene', '1:Policies'])
    expect((await call('DELETE', `/demo-steps/${reportsId}`)).status).toBe(404)
    const added = await call<StepRow>('POST', '/demo-steps', { productId: vaultId, title: 'Wrap up', durationMinutes: 2, role: 'closing' })
    expect(added.json.data.position).toBe(2)
  })

  it('audits each change and removes steps with their product', async () => {
    const rows = await testDb.select({ action: schema.auditEvents.action }).from(schema.auditEvents)
    const actions = rows.map((r) => r.action)
    for (const a of ['demo_step.create', 'demo_step.update', 'demo_step.reorder', 'demo_step.delete']) expect(actions).toContain(a)
    await testDb.delete(schema.products).where(eq(schema.products.id, shieldId))
    expect(await testDb.select().from(schema.demoSteps).where(eq(schema.demoSteps.productId, shieldId))).toEqual([])
  })
})
