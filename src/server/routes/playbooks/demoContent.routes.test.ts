// Demos, phase 2 (v1.486.0), against pglite: Playbooks → Demo Content →
// Discovery Questions and Objections.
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

interface Row {
  id: string; productId: string | null; position: number; question: string; updatedBy: string | null
  hint?: string; answer?: string; options?: { label: string; impactType: string; impactText: string }[]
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

async function listed(path: string, productId: string): Promise<string[]> {
  const res = await call<Row[]>('GET', `${path}?productId=${productId}`)
  return res.json.data.map((r) => `${r.position}:${r.question}`)
}

const twoOptions = [
  { label: 'Spreadsheets', impactType: 'warn', impactText: 'Lead with the import step' },
  { label: 'Another tool', impactType: 'info', impactText: '' },
]

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  adminId = admin!.id
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  const [shield] = await testDb.insert(schema.products).values({ name: 'Acme Shield' }).returning()
  vaultId = vault!.id
  shieldId = shield!.id
  const { demoDiscoveryRoutes } = await import('./demoDiscovery.js')
  const { demoObjectionsRoutes } = await import('./demoObjections.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: adminId, email: 'admin@example.com' }; next() })
  app.use('/api/playbooks', demoDiscoveryRoutes)
  app.use('/api/playbooks', demoObjectionsRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('discovery questions and objections while Demos is off', () => {
  it('refuses every route', async () => {
    await setDemos(false)
    for (const path of ['/demo-discovery-questions', '/demo-objections']) {
      for (const [method, suffix, body] of [
        ['GET', `?productId=${vaultId}`, undefined],
        ['GET', '/summary', undefined],
        ['POST', '', { productId: vaultId, question: 'Q', answer: 'A', options: twoOptions }],
        ['PATCH', `/${crypto.randomUUID()}`, { question: 'Q' }],
        ['DELETE', `/${crypto.randomUUID()}`, undefined],
        ['POST', '/reorder', { productId: vaultId, ids: [crypto.randomUUID()] }],
      ] as const) {
        const res = await call(method, `${path}${suffix}`, body)
        expect(res.status).toBe(409)
        expect(res.json.error).toBe('errors.demos.disabled')
      }
    }
  })
})

describe('discovery questions', () => {
  const path = '/demo-discovery-questions'
  let todayId = ''
  let sizeId = ''
  let timingId = ''

  it('adds questions to the end of a product, cleaned up', async () => {
    await setDemos(true)
    const today = await call<Row>('POST', path, {
      productId: vaultId, question: '  How do you track secrets today? ', hint: ' Listen for manual work ',
      options: [
        { label: ' Spreadsheets ', impactType: 'warn', impactText: ' Lead with the import step ' },
        { label: '', impactType: 'ok', impactText: 'dropped: no label' },
        { label: 'Another tool' },
      ],
    })
    expect(today.status).toBe(201)
    expect(today.json.data).toMatchObject({
      position: 0, question: 'How do you track secrets today?', hint: 'Listen for manual work', updatedBy: adminId,
      options: [
        { label: 'Spreadsheets', impactType: 'warn', impactText: 'Lead with the import step' },
        { label: 'Another tool', impactType: 'info', impactText: '' },
      ],
    })
    todayId = today.json.data.id
    sizeId = (await call<Row>('POST', path, { productId: vaultId, question: 'How many teams?', options: twoOptions })).json.data.id
    timingId = (await call<Row>('POST', path, { productId: vaultId, question: 'When do you need it?', options: twoOptions })).json.data.id
    await call('POST', path, { productId: shieldId, question: 'Shield question', options: twoOptions })
    expect(await listed(path, vaultId)).toEqual(['0:How do you track secrets today?', '1:How many teams?', '2:When do you need it?'])
    expect(await listed(path, shieldId)).toEqual(['0:Shield question'])
  })

  it('refuses a question that is not valid or belongs to no product', async () => {
    for (const body of [
      { productId: vaultId, question: '', options: twoOptions },
      { productId: vaultId, question: 'No answers' },
      { productId: vaultId, question: 'One answer', options: [twoOptions[0], { label: '  ' }] },
      { productId: vaultId, question: 'Same answer twice', options: [{ label: 'Yes' }, { label: 'yes' }] },
      { productId: vaultId, question: 'Bad meaning', options: [{ label: 'A', impactType: 'bad' }, { label: 'B' }] },
      { productId: vaultId, question: 'Too many', options: Array.from({ length: 13 }, (_, i) => ({ label: `Answer ${i}` })) },
      { productId: 'nope', question: 'No product', options: twoOptions },
    ]) {
      const res = await call('POST', path, body)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('errors.demos.discovery_invalid')
    }
    const missing = await call('POST', path, { productId: crypto.randomUUID(), question: 'Orphan', options: twoOptions })
    expect(missing.status).toBe(404)
    expect(missing.json.error).toBe('errors.demos.product_not_found')
    expect((await call('GET', path)).status).toBe(400)
  })

  it('edits only the fields sent', async () => {
    const res = await call<Row>('PATCH', `${path}/${sizeId}`, { hint: 'More than five changes the pitch' })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({ question: 'How many teams?', hint: 'More than five changes the pitch', position: 1 })
    expect(res.json.data.options).toHaveLength(2)
    expect((await call('PATCH', `${path}/${sizeId}`, { options: [{ label: 'Only one' }] })).status).toBe(400)
    expect((await call('PATCH', `${path}/${crypto.randomUUID()}`, { question: 'Ghost' })).status).toBe(404)
    expect((await call('PATCH', `${path}/not-an-id`, { question: 'Ghost' })).status).toBe(404)
  })

  it('counts, reorders and deletes within one product', async () => {
    const summary = await call<{ productId: string; count: number }[]>('GET', `${path}/summary`)
    expect(new Map(summary.json.data.map((r) => [r.productId, r.count]))).toEqual(new Map([[vaultId, 3], [shieldId, 1]]))
    const res = await call<Row[]>('POST', `${path}/reorder`, { productId: vaultId, ids: [timingId, todayId, sizeId] })
    expect(res.status).toBe(200)
    expect(res.json.data.map((r) => r.question)).toEqual(['When do you need it?', 'How do you track secrets today?', 'How many teams?'])
    for (const ids of [[timingId, todayId], [timingId, todayId, todayId], [timingId, todayId, crypto.randomUUID()]]) {
      const bad = await call('POST', `${path}/reorder`, { productId: vaultId, ids })
      expect(bad.status).toBe(409)
      expect(bad.json.error).toBe('errors.demos.reorder_mismatch')
    }
    expect((await call('DELETE', `${path}/${todayId}`)).status).toBe(200)
    expect((await call('DELETE', `${path}/${todayId}`)).status).toBe(404)
    expect(await listed(path, vaultId)).toEqual(['0:When do you need it?', '1:How many teams?'])
    expect(await listed(path, shieldId)).toEqual(['0:Shield question'])
  })
})

describe('objections', () => {
  const path = '/demo-objections'
  let priceId = ''
  let buildId = ''
  let laterId = ''

  it('adds, validates and edits', async () => {
    const price = await call<Row>('POST', path, { productId: vaultId, question: ' It costs too much ', answer: ' Compare it with one incident. ' })
    expect(price.status).toBe(201)
    expect(price.json.data).toMatchObject({ position: 0, question: 'It costs too much', answer: 'Compare it with one incident.', updatedBy: adminId })
    priceId = price.json.data.id
    buildId = (await call<Row>('POST', path, { productId: vaultId, question: 'We can build this', answer: 'You can; here is what it takes.' })).json.data.id
    laterId = (await call<Row>('POST', path, { productId: vaultId, question: 'Not this year', answer: 'What changes next year?' })).json.data.id
    await call('POST', path, { productId: shieldId, question: 'Shield objection', answer: 'Shield answer' })
    for (const body of [
      { productId: vaultId, question: '', answer: 'A' },
      { productId: vaultId, question: 'No answer', answer: '   ' },
      { productId: vaultId, question: 'Q'.repeat(501), answer: 'A' },
      { productId: 'nope', question: 'Q', answer: 'A' },
    ]) {
      const res = await call('POST', path, body)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('errors.demos.objection_invalid')
    }
    expect((await call('POST', path, { productId: crypto.randomUUID(), question: 'Q', answer: 'A' })).json.error).toBe('errors.demos.product_not_found')
    const edited = await call<Row>('PATCH', `${path}/${buildId}`, { answer: 'Count the upkeep, not the first build.' })
    expect(edited.json.data).toMatchObject({ question: 'We can build this', answer: 'Count the upkeep, not the first build.', position: 1 })
    expect((await call('PATCH', `${path}/${buildId}`, { answer: '' })).status).toBe(400)
    expect((await call('PATCH', `${path}/${crypto.randomUUID()}`, { answer: 'Ghost' })).status).toBe(404)
  })

  it('counts, reorders and deletes within one product', async () => {
    const summary = await call<{ productId: string; count: number }[]>('GET', `${path}/summary`)
    expect(new Map(summary.json.data.map((r) => [r.productId, r.count]))).toEqual(new Map([[vaultId, 3], [shieldId, 1]]))
    const res = await call<Row[]>('POST', `${path}/reorder`, { productId: vaultId, ids: [laterId, priceId, buildId] })
    expect(res.json.data.map((r) => r.question)).toEqual(['Not this year', 'It costs too much', 'We can build this'])
    const bad = await call('POST', `${path}/reorder`, { productId: shieldId, ids: [laterId] })
    expect(bad.status).toBe(409)
    expect((await call('DELETE', `${path}/${laterId}`)).status).toBe(200)
    expect(await listed(path, vaultId)).toEqual(['0:It costs too much', '1:We can build this'])
    expect(await listed(path, shieldId)).toEqual(['0:Shield objection'])
  })
})

describe('content for All products and open questions (v1.541.0)', () => {
  const path = '/demo-discovery-questions'
  const starter = [
    { groupLabel: 'Value / Impact', question: 'Who benefits first?' },
    { groupLabel: 'Value / Impact', question: 'What is the most valuable part so far?' },
    { groupLabel: 'Competition', question: 'What else are you evaluating?' },
  ]

  it('keeps an All products list beside the products\' lists', async () => {
    const open = await call<Row & { kind: string; groupLabel: string }>('POST', path, { productId: 'all', kind: 'open', groupLabel: 'Compare', question: 'How does this compare to today?' })
    expect(open.status).toBe(201)
    expect(open.json.data).toMatchObject({ productId: null, position: 0, kind: 'open', groupLabel: 'Compare', options: [] })
    // A choice question still needs its answers, for All products too.
    expect((await call('POST', path, { productId: 'all', question: 'No answers' })).status).toBe(400)
    const choice = await call<Row>('POST', path, { productId: 'all', question: 'Who owns this today?', options: twoOptions })
    expect(choice.json.data).toMatchObject({ productId: null, position: 1 })
    expect(await listed(path, 'all')).toEqual(['0:How does this compare to today?', '1:Who owns this today?'])
    const summary = await call<{ productId: string; count: number }[]>('GET', `${path}/summary`)
    expect(summary.json.data.find((r) => r.productId === 'all')?.count).toBe(2)
    expect((await call('GET', `${path}?productId=everything`)).status).toBe(400)

    // An open question never takes answers; its heading and text can change.
    const edited = await call<Row & { kind: string; groupLabel: string }>('PATCH', `${path}/${open.json.data.id}`, { groupLabel: 'Compare / Contrast', options: twoOptions })
    expect(edited.json.data).toMatchObject({ kind: 'open', groupLabel: 'Compare / Contrast', options: [] })

    const reordered = await call<Row[]>('POST', `${path}/reorder`, { productId: 'all', ids: [choice.json.data.id, open.json.data.id] })
    expect(reordered.json.data.map((r) => r.question)).toEqual(['Who owns this today?', 'How does this compare to today?'])
    expect((await call('DELETE', `${path}/${choice.json.data.id}`)).status).toBe(200)
    expect(await listed(path, 'all')).toEqual(['0:How does this compare to today?'])
    // The products' own lists are untouched.
    expect((await listed(path, vaultId)).length).toBeGreaterThan(0)
  })

  it('adds the starter questions once', async () => {
    const first = await call<(Row & { kind: string; groupLabel: string })[]>('POST', `${path}/starter`, { items: [...starter, { groupLabel: 'Compare', question: 'how does this compare to TODAY?' }] })
    expect(first.status).toBe(201)
    expect(first.json.data.map((r) => `${r.position}:${r.kind}:${r.groupLabel}:${r.question}`)).toEqual([
      '0:open:Compare / Contrast:How does this compare to today?',
      '1:open:Value / Impact:Who benefits first?',
      '2:open:Value / Impact:What is the most valuable part so far?',
      '3:open:Competition:What else are you evaluating?',
    ])
    expect(first.json.data.every((r) => r.productId === null)).toBe(true)
    const again = await call<Row[]>('POST', `${path}/starter`, { items: starter })
    expect(again.status).toBe(200)
    expect(again.json.data).toHaveLength(4)
    expect((await call('POST', `${path}/starter`, { items: [] })).status).toBe(400)
  })

  it('takes an objection for All products', async () => {
    const res = await call<Row>('POST', '/demo-objections', { productId: 'all', question: 'No time this quarter', answer: 'Start with one team.' })
    expect(res.status).toBe(201)
    expect(res.json.data).toMatchObject({ productId: null, position: 0 })
    expect(await listed('/demo-objections', 'all')).toEqual(['0:No time this quarter'])
  })
})

describe('demo content housekeeping', () => {
  it('audits each change and removes content with its product', async () => {
    const rows = await testDb.select({ action: schema.auditEvents.action }).from(schema.auditEvents)
    const actions = rows.map((r) => r.action)
    for (const kind of ['demo_discovery', 'demo_objection']) {
      for (const verb of ['create', 'update', 'reorder', 'delete']) expect(actions).toContain(`${kind}.${verb}`)
    }
    await testDb.delete(schema.products).where(eq(schema.products.id, shieldId))
    expect(await testDb.select().from(schema.demoDiscoveryQuestions).where(eq(schema.demoDiscoveryQuestions.productId, shieldId))).toEqual([])
    expect(await testDb.select().from(schema.demoObjections).where(eq(schema.demoObjections.productId, shieldId))).toEqual([])
  })
})
