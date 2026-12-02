// Demos, phase 2 (v1.487.0), against pglite: Playbooks → Demo Content →
// Competitor Cards and Rescue Me Answers.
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

interface Card { id: string; productId: string; position: number; competitor: string; points: { headline: string; detail: string }[]; updatedBy: string | null }
interface Answer { id: string; question: string; answer: string; keywords: string[]; allProducts: boolean; productIds: string[] }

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

async function cards(productId: string): Promise<string[]> {
  const res = await call<Card[]>('GET', `/demo-competitor-cards?productId=${productId}`)
  return res.json.data.map((r) => `${r.position}:${r.competitor}`)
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
  const { demoCompetitorsRoutes } = await import('./demoCompetitors.js')
  const { demoRescueRoutes } = await import('./demoRescue.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: adminId, email: 'admin@example.com' }; next() })
  app.use('/api/playbooks', demoCompetitorsRoutes)
  app.use('/api/playbooks', demoRescueRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('competitor cards and Rescue Me answers while Demos is off', () => {
  it('refuses every route', async () => {
    await setDemos(false)
    for (const [method, path, body] of [
      ['GET', `/demo-competitor-cards?productId=${vaultId}`, undefined],
      ['GET', '/demo-competitor-cards/summary', undefined],
      ['POST', '/demo-competitor-cards', { productId: vaultId, competitor: 'Globex' }],
      ['PATCH', `/demo-competitor-cards/${crypto.randomUUID()}`, { competitor: 'Globex' }],
      ['DELETE', `/demo-competitor-cards/${crypto.randomUUID()}`, undefined],
      ['POST', '/demo-competitor-cards/reorder', { productId: vaultId, ids: [crypto.randomUUID()] }],
      ['GET', '/demo-rescue-answers', undefined],
      ['POST', '/demo-rescue-answers', { question: 'Q', answer: 'A' }],
      ['PATCH', `/demo-rescue-answers/${crypto.randomUUID()}`, { answer: 'A' }],
      ['DELETE', `/demo-rescue-answers/${crypto.randomUUID()}`, undefined],
    ] as const) {
      const res = await call(method, path, body)
      expect(res.status).toBe(409)
      expect(res.json.error).toBe('errors.demos.disabled')
    }
  })
})

describe('competitor cards', () => {
  const path = '/demo-competitor-cards'
  let globexId = ''
  let initechId = ''
  let umbrellaId = ''

  it('adds cards to the end of a product, cleaned up', async () => {
    await setDemos(true)
    const globex = await call<Card>('POST', path, {
      productId: vaultId, competitor: '  Globex Safe ',
      points: [{ headline: ' Flat pricing ', detail: ' No per-seat fee. ' }, { headline: '  ', detail: 'dropped' }, { headline: 'Open API' }],
    })
    expect(globex.status).toBe(201)
    expect(globex.json.data).toMatchObject({
      position: 0, competitor: 'Globex Safe', updatedBy: adminId,
      points: [{ headline: 'Flat pricing', detail: 'No per-seat fee.' }, { headline: 'Open API', detail: '' }],
    })
    globexId = globex.json.data.id
    initechId = (await call<Card>('POST', path, { productId: vaultId, competitor: 'Initech Keys' })).json.data.id
    umbrellaId = (await call<Card>('POST', path, { productId: vaultId, competitor: 'Umbrella Lock' })).json.data.id
    // The same competitor can have a card on another product.
    expect((await call('POST', path, { productId: shieldId, competitor: 'Globex Safe' })).status).toBe(201)
    expect(await cards(vaultId)).toEqual(['0:Globex Safe', '1:Initech Keys', '2:Umbrella Lock'])
  })

  it('refuses a card that is not valid, repeats a competitor or belongs to no product', async () => {
    for (const body of [
      { productId: vaultId, competitor: '' },
      { productId: vaultId, competitor: 'C'.repeat(201) },
      { productId: vaultId, competitor: 'Too many', points: Array.from({ length: 21 }, (_, i) => ({ headline: `Point ${i}` })) },
      { productId: 'nope', competitor: 'No product' },
    ]) {
      const res = await call('POST', path, body)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('errors.demos.competitor_invalid')
    }
    const again = await call('POST', path, { productId: vaultId, competitor: 'globex safe' })
    expect(again.status).toBe(409)
    expect(again.json.error).toBe('errors.demos.competitor_duplicate')
    expect((await call('POST', path, { productId: crypto.randomUUID(), competitor: 'Orphan' })).json.error).toBe('errors.demos.product_not_found')
    expect((await call('GET', path)).status).toBe(400)
  })

  it('edits only the fields sent, and keeps names apart within a product', async () => {
    const res = await call<Card>('PATCH', `${path}/${initechId}`, { points: [{ headline: 'Runs on-premises', detail: '' }] })
    expect(res.json.data).toMatchObject({ competitor: 'Initech Keys', position: 1, points: [{ headline: 'Runs on-premises', detail: '' }] })
    // Renaming a card to its own name in another case is fine; to a sibling's name is not.
    expect((await call('PATCH', `${path}/${initechId}`, { competitor: 'INITECH Keys' })).status).toBe(200)
    const clash = await call('PATCH', `${path}/${initechId}`, { competitor: 'Umbrella lock' })
    expect(clash.status).toBe(409)
    expect((await call('PATCH', `${path}/${crypto.randomUUID()}`, { competitor: 'Ghost' })).status).toBe(404)
    expect((await call('PATCH', `${path}/not-an-id`, { competitor: 'Ghost' })).status).toBe(404)
  })

  it('counts, reorders and deletes within one product', async () => {
    const summary = await call<{ productId: string; count: number }[]>('GET', `${path}/summary`)
    expect(new Map(summary.json.data.map((r) => [r.productId, r.count]))).toEqual(new Map([[vaultId, 3], [shieldId, 1]]))
    const res = await call<Card[]>('POST', `${path}/reorder`, { productId: vaultId, ids: [umbrellaId, globexId, initechId] })
    expect(res.json.data.map((r) => r.competitor)).toEqual(['Umbrella Lock', 'Globex Safe', 'INITECH Keys'])
    const bad = await call('POST', `${path}/reorder`, { productId: vaultId, ids: [umbrellaId, globexId] })
    expect(bad.status).toBe(409)
    expect(bad.json.error).toBe('errors.demos.reorder_mismatch')
    expect((await call('DELETE', `${path}/${globexId}`)).status).toBe(200)
    expect((await call('DELETE', `${path}/${globexId}`)).status).toBe(404)
    expect(await cards(vaultId)).toEqual(['0:Umbrella Lock', '1:INITECH Keys'])
    expect(await cards(shieldId)).toEqual(['0:Globex Safe'])
  })
})

describe('Rescue Me answers', () => {
  const path = '/demo-rescue-answers'
  let pricingId = ''
  let ssoId = ''

  it('adds answers for every product or for named ones, cleaned up', async () => {
    const pricing = await call<Answer>('POST', path, { question: ' How is it priced? ', answer: ' Per vault, not per seat. ', keywords: [' Pricing ', 'pricing', '', 'Per  Seat'] })
    expect(pricing.status).toBe(201)
    expect(pricing.json.data).toMatchObject({ question: 'How is it priced?', answer: 'Per vault, not per seat.', keywords: ['pricing', 'per seat'], allProducts: true, productIds: [] })
    pricingId = pricing.json.data.id
    const sso = await call<Answer>('POST', path, { question: 'Does it support single sign-on?', answer: 'Yes, SAML and OIDC.', allProducts: false, productIds: [vaultId, shieldId, vaultId] })
    expect(sso.json.data.keywords).toEqual([])
    expect(sso.json.data.allProducts).toBe(false)
    expect([...sso.json.data.productIds].sort()).toEqual([vaultId, shieldId].sort())
    ssoId = sso.json.data.id
    const list = await call<Answer[]>('GET', path)
    expect(list.json.data.map((a) => a.question)).toEqual(['Does it support single sign-on?', 'How is it priced?'])
  })

  it('refuses an answer that is not valid, repeats a question or names a missing product', async () => {
    for (const body of [
      { question: '', answer: 'A' },
      { question: 'No answer', answer: '  ' },
      { question: 'Long keyword', answer: 'A', keywords: ['k'.repeat(61)] },
      { question: 'Too many keywords', answer: 'A', keywords: Array.from({ length: 21 }, (_, i) => `keyword ${i}`) },
      { question: 'Bad product', answer: 'A', allProducts: false, productIds: ['nope'] },
      { question: 'For no product', answer: 'A', allProducts: false, productIds: [] },
    ]) {
      const res = await call('POST', path, body)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('errors.demos.rescue_invalid')
    }
    const again = await call('POST', path, { question: 'how is it PRICED?', answer: 'A' })
    expect(again.status).toBe(409)
    expect(again.json.error).toBe('errors.demos.rescue_duplicate')
    const missing = await call('POST', path, { question: 'Orphan', answer: 'A', allProducts: false, productIds: [crypto.randomUUID()] })
    expect(missing.status).toBe(404)
    expect(missing.json.error).toBe('errors.demos.product_not_found')
  })

  it('edits only the fields sent, including which products an answer is for', async () => {
    const res = await call<Answer>('PATCH', `${path}/${ssoId}`, { keywords: ['SSO', 'saml'] })
    expect(res.json.data).toMatchObject({ question: 'Does it support single sign-on?', keywords: ['sso', 'saml'] })
    expect(res.json.data.productIds).toHaveLength(2)
    const narrowed = await call<Answer>('PATCH', `${path}/${ssoId}`, { scope: { allProducts: false, productIds: [vaultId] } })
    expect(narrowed.json.data).toMatchObject({ allProducts: false, productIds: [vaultId] })
    const everywhere = await call<Answer>('PATCH', `${path}/${ssoId}`, { scope: { allProducts: true, productIds: [vaultId] } })
    expect(everywhere.json.data).toMatchObject({ allProducts: true, productIds: [] })
    expect((await call('PATCH', `${path}/${ssoId}`, { question: 'How is it priced?' })).status).toBe(409)
    expect((await call('PATCH', `${path}/${ssoId}`, { scope: { allProducts: false, productIds: [] } })).status).toBe(400)
    expect((await call('PATCH', `${path}/${ssoId}`, { scope: { allProducts: false, productIds: [crypto.randomUUID()] } })).status).toBe(404)
    expect((await call('PATCH', `${path}/${crypto.randomUUID()}`, { answer: 'Ghost' })).status).toBe(404)
    await call('PATCH', `${path}/${ssoId}`, { scope: { allProducts: false, productIds: [shieldId] } })
  })

  it('deletes an answer', async () => {
    expect((await call('DELETE', `${path}/${pricingId}`)).status).toBe(200)
    expect((await call('DELETE', `${path}/${pricingId}`)).status).toBe(404)
    expect((await call<Answer[]>('GET', path)).json.data.map((a) => a.id)).toEqual([ssoId])
  })
})

describe('demo content housekeeping', () => {
  it('audits each change and drops a deleted product from cards and answers', async () => {
    const rows = await testDb.select({ action: schema.auditEvents.action }).from(schema.auditEvents)
    const actions = rows.map((r) => r.action)
    for (const a of ['demo_competitor.create', 'demo_competitor.update', 'demo_competitor.reorder', 'demo_competitor.delete', 'demo_rescue.create', 'demo_rescue.update', 'demo_rescue.delete']) {
      expect(actions).toContain(a)
    }
    await testDb.delete(schema.products).where(eq(schema.products.id, shieldId))
    expect(await testDb.select().from(schema.demoCompetitorCards).where(eq(schema.demoCompetitorCards.productId, shieldId))).toEqual([])
    // The answer stays but is for no product now; it is never widened to every product.
    const list = await call<Answer[]>('GET', '/demo-rescue-answers')
    expect(list.json.data).toHaveLength(1)
    expect(list.json.data[0]).toMatchObject({ allProducts: false, productIds: [] })
  })
})
