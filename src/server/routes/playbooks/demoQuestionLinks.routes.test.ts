// Ask During (v1.584.0), against pglite: tying Discovery Questions and Open-Ended Questions to use cases and steps.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { AskTargetProduct, QuestionAsk } from '../../../shared/demoQuestionLinks.js'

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
let shieldId = ''
let proveId = ''
let changeId = ''
let blockId = ''
let auditStep = ''
let permsStep = ''
let builderStep = ''
let alertStep = ''

interface Asked { id: string; askDuring: QuestionAsk[] }

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

async function made<T extends { id: string }>(path: string, body: unknown): Promise<T> {
  const res = await call<T>('POST', path, body)
  expect(res.status).toBe(201)
  return res.json.data
}

const choice = (question: string, extra: object = {}) => ({
  productId: vaultId, question, options: [{ label: 'Yes', impactType: 'ok', impactText: '' }, { label: 'No', impactType: 'warn', impactText: '' }], ...extra,
})

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  const [shield] = await testDb.insert(schema.products).values({ name: 'Acme Shield' }).returning()
  vaultId = vault!.id
  shieldId = shield!.id
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demoStepsRoutes } = await import('./demoSteps.js')
  const { demoUseCasesRoutes } = await import('./demoUseCases.js')
  const { demoDiscoveryRoutes } = await import('./demoDiscovery.js')
  const { demoOpenQuestionsRoutes } = await import('./demoOpenQuestions.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    ;(req as unknown as { user: { id: string; email: string; isAppAdmin: boolean } }).user = { id: admin!.id, email: 'admin@example.com', isAppAdmin: true }
    next()
  })
  for (const r of [demoUseCasesRoutes, demoStepsRoutes, demoDiscoveryRoutes, demoOpenQuestionsRoutes]) app.use('/api/playbooks', r)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  proveId = (await made<{ id: string }>('/demo-use-cases', { productId: vaultId, title: 'Prove who changed what' })).id
  changeId = (await made<{ id: string }>('/demo-use-cases', { productId: vaultId, title: 'Change a workflow' })).id
  blockId = (await made<{ id: string }>('/demo-use-cases', { productId: shieldId, title: 'Block a threat' })).id
  const step = async (productId: string, title: string, useCaseId: string) => (await made<{ id: string }>('/demo-steps', { productId, title, durationMinutes: 5, useCaseId })).id
  auditStep = await step(vaultId, 'Audit trail', proveId)
  permsStep = await step(vaultId, 'Permissions', proveId)
  builderStep = await step(vaultId, 'Builder', changeId)
  alertStep = await step(shieldId, 'Alert', blockId)
})

describe('Ask During', () => {
  it('lists every product\'s use cases with their steps for the picker', async () => {
    const res = await call<AskTargetProduct[]>('GET', '/demo-use-cases/ask-targets')
    expect(res.status).toBe(200)
    expect(res.json.data.map((p) => p.productName)).toEqual(['Acme Shield', 'Acme Vault'])
    const vault = res.json.data.find((p) => p.productId === vaultId)!
    expect(vault.useCases.map((u) => [u.title, u.steps.map((s) => s.title)])).toEqual([['Prove who changed what', ['Audit trail', 'Permissions']], ['Change a workflow', ['Builder']]])
  })

  it('ties a discovery question to a whole use case and to single steps, and reads them back', async () => {
    const q = await made<Asked>('/demo-discovery-questions', choice('Do you audit changes today?', {
      askDuring: [{ useCaseId: proveId, stepId: auditStep }, { useCaseId: changeId, stepId: null }, { useCaseId: changeId, stepId: builderStep }],
    }))
    // The step of a use case tied whole is covered by it.
    const want = [{ useCaseId: proveId, stepId: auditStep }, { useCaseId: changeId, stepId: null }]
    const same = (got: QuestionAsk[]) => { expect(got).toHaveLength(want.length); expect(got).toEqual(expect.arrayContaining(want)) }
    same(q.askDuring)
    const list = await call<Asked[]>('GET', `/demo-discovery-questions?productId=${vaultId}`)
    same(list.json.data.find((x) => x.id === q.id)!.askDuring)

    const kept = await call<Asked>('PATCH', `/demo-discovery-questions/${q.id}`, { hint: 'Ask early.' })
    same(kept.json.data.askDuring)
    const cleared = await call<Asked>('PATCH', `/demo-discovery-questions/${q.id}`, { askDuring: [] })
    expect(cleared.json.data.askDuring).toEqual([])
    expect(await testDb.select().from(schema.demoQuestionLinks).where(eq(schema.demoQuestionLinks.discoveryQuestionId, q.id))).toHaveLength(0)
  })

  it('refuses a tie outside the question\'s product, to a step of another use case, or to something gone', async () => {
    for (const askDuring of [
      [{ useCaseId: blockId, stepId: null }],
      [{ useCaseId: proveId, stepId: builderStep }],
      [{ useCaseId: crypto.randomUUID(), stepId: null }],
    ]) {
      const res = await call('POST', '/demo-discovery-questions', choice(`Refused ${crypto.randomUUID()}`, { askDuring }))
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('errors.demos.question_links_invalid')
    }
    // A question kept for All products may be tied in any product.
    const all = await made<Asked>('/demo-discovery-questions', choice('Who signs off?', { productId: 'all', askDuring: [{ useCaseId: blockId, stepId: alertStep }, { useCaseId: proveId, stepId: null }] }))
    expect(all.askDuring).toHaveLength(2)
  })

  it('keeps an open-ended question\'s whole use case tie as the use case\'s own pick', async () => {
    const q = await made<Asked>('/demo-open-questions', { question: 'What would this change for your team?', allProducts: true, askDuring: [{ useCaseId: proveId, stepId: null }, { useCaseId: changeId, stepId: builderStep }] })
    expect(q.askDuring).toEqual([{ useCaseId: proveId, stepId: null }, { useCaseId: changeId, stepId: builderStep }])
    const picks = await testDb.select().from(schema.demoUseCaseLinks).where(eq(schema.demoUseCaseLinks.questionId, q.id))
    expect(picks.map((p) => p.useCaseId)).toEqual([proveId])
    const stepLinks = await testDb.select().from(schema.demoQuestionLinks).where(eq(schema.demoQuestionLinks.openQuestionId, q.id))
    expect(stepLinks.map((l) => l.stepId)).toEqual([builderStep])

    // Narrowing the question to another product cannot keep ties in the first.
    const narrowed = await call('PATCH', `/demo-open-questions/${q.id}`, { scope: { allProducts: false, productIds: [shieldId] } })
    expect(narrowed.status).toBe(400)
    expect(narrowed.json.error).toBe('errors.demos.question_links_invalid')
    const moved = await call<Asked>('PATCH', `/demo-open-questions/${q.id}`, { scope: { allProducts: false, productIds: [shieldId] }, askDuring: [{ useCaseId: blockId, stepId: alertStep }] })
    expect(moved.status).toBe(200)
    expect(moved.json.data.askDuring).toEqual([{ useCaseId: blockId, stepId: alertStep }])
    expect(await testDb.select().from(schema.demoUseCaseLinks).where(eq(schema.demoUseCaseLinks.questionId, q.id))).toHaveLength(0)
  })

  it('gives the presenter the questions tied to single steps, and drops a tie with its step', async () => {
    const q = await made<Asked>('/demo-open-questions', { question: 'How long does this take you today?', allProducts: true, askDuring: [{ useCaseId: proveId, stepId: permsStep }] })
    const { useCaseScripts } = await import('../../services/playbooks/useCases.js')
    const script = (await useCaseScripts([vaultId])).find((s) => s.useCaseId === proveId)
    expect(script?.stepQuestions).toEqual([{ id: q.id, question: 'How long does this take you today?', stepId: permsStep }])

    const gone = await call('DELETE', `/demo-steps/${permsStep}`)
    expect(gone.status).toBe(200)
    expect(await testDb.select().from(schema.demoQuestionLinks).where(eq(schema.demoQuestionLinks.openQuestionId, q.id))).toHaveLength(0)
    const list = await call<Asked[]>('GET', '/demo-open-questions')
    expect(list.json.data.find((x) => x.id === q.id)!.askDuring).toEqual([])
  })
})
