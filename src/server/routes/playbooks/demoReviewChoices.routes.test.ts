// Playbooks → After The Demo (v1.580.0), against pglite.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import { BASE_REVIEW_CHOICES } from '../../../shared/demoReviewChoices.js'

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
const ids = { admin: '', rep: '' }
type Who = keyof typeof ids

interface Choice {
  id: string; kind: string; key: string | null; label: string | null; icon: string | null; iconColor: string | null
  category: string | null; allProducts: boolean; productIds: string[]; position: number
  approval?: { approved: boolean; canDelete: boolean }
}

async function call<T = unknown>(who: Who, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-user': who },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}

const list = async (kind: string) => (await call<Choice[]>('admin', 'GET', '/demo-review-choices')).json.data.filter((c) => c.kind === kind)

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
  const [rep] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'rep@example.com', displayName: 'Riley Rep' }).returning()
  ids.admin = admin!.id
  ids.rep = rep!.id
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: rep!.id, role: 'contributor' })
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault' }).returning()
  vaultId = vault!.id
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demoReviewChoicesRoutes } = await import('./demoReviewChoices.js')
  const { contentApprovalRoutes } = await import('./approval.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const who = String(req.headers['x-test-user']) as Who
    ;(req as unknown as { user: unknown }).user = { id: ids[who], email: `${who}@example.com`, displayName: who, isAppAdmin: who === 'admin' }
    next()
  })
  app.use('/api/playbooks', demoReviewChoicesRoutes)
  app.use('/api/playbooks', contentApprovalRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('Playbooks → After The Demo', () => {
  it('starts every install with the base items, approved, for every product, in order', async () => {
    const all = (await call<Choice[]>('admin', 'GET', '/demo-review-choices')).json.data
    expect(all).toHaveLength(BASE_REVIEW_CHOICES.length)
    expect((await list('assessment')).map((c) => [c.key, c.category])).toEqual([
      ['strong_fit', 'fit'], ['partial_fit', 'partial'], ['gap_identified', 'gap'], ['not_a_fit', 'not_fit'],
    ])
    expect(all.every((c) => c.label === null && c.allProducts && c.approval?.approved)).toBe(true)
  })

  it('adds an item at the end of its list, with icon, color, category and products', async () => {
    const added = await call<Choice>('admin', 'POST', '/demo-review-choices', {
      kind: 'assessment', label: ' Needs Integration ', icon: 'Wrench', iconColor: '#d97706', category: 'partial', allProducts: false, productIds: [vaultId],
    })
    expect(added.status).toBe(201)
    expect(added.json.data).toMatchObject({ kind: 'assessment', label: 'Needs Integration', category: 'partial', productIds: [vaultId], position: 4 })
  })

  it('refuses a wrong category, a bad color, a repeated name or no product', async () => {
    const bad = (body: Record<string, unknown>) => call('admin', 'POST', '/demo-review-choices', { kind: 'sentiment', label: 'Curious', category: 'positive', ...body })
    expect((await bad({ category: 'fit' })).json.error).toBe('errors.demos.review_choice_invalid')
    expect((await bad({ category: null })).json.error).toBe('errors.demos.review_choice_invalid')
    expect((await bad({ iconColor: 'red' })).json.error).toBe('errors.demos.review_choice_invalid')
    expect((await bad({ allProducts: false })).json.error).toBe('errors.demos.review_choice_invalid')
    expect((await call('admin', 'POST', '/demo-review-choices', { kind: 'next_step', label: 'Workshop', category: 'fit' })).status).toBe(400)
    expect((await call('admin', 'POST', '/demo-review-choices', { kind: 'next_step', label: 'Workshop' })).status).toBe(201)
    const again = await call('admin', 'POST', '/demo-review-choices', { kind: 'next_step', label: 'WORKSHOP' })
    expect([again.status, again.json.error]).toEqual([409, 'errors.demos.review_choice_duplicate'])
    // The same name in another list is fine.
    expect((await call('admin', 'POST', '/demo-review-choices', { kind: 'follow_up', label: 'Workshop' })).status).toBe(201)
  })

  it('renames a base item and brings its locale text back', async () => {
    const stalled = (await list('next_step')).find((c) => c.key === 'stalled')!
    expect((await call<Choice>('admin', 'PATCH', `/demo-review-choices/${stalled.id}`, { label: 'On hold' })).json.data.label).toBe('On hold')
    expect((await call<Choice>('admin', 'PATCH', `/demo-review-choices/${stalled.id}`, { label: null })).json.data).toMatchObject({ key: 'stalled', label: null })
    const workshop = (await list('next_step')).find((c) => c.label === 'Workshop')!
    expect((await call('admin', 'PATCH', `/demo-review-choices/${workshop.id}`, { label: null })).status).toBe(400)
  })

  it('reorders a whole list, and refuses a partial one', async () => {
    const before = await list('sentiment')
    const ids2 = before.map((c) => c.id).reverse()
    const res = await call<Choice[]>('admin', 'PUT', '/demo-review-choices/order', { kind: 'sentiment', ids: ids2 })
    expect(res.json.data.map((c) => c.id)).toEqual(ids2)
    expect((await call('admin', 'PUT', '/demo-review-choices/order', { kind: 'sentiment', ids: ids2.slice(1) })).status).toBe(400)
  })

  it('keeps a contributor\'s item unapproved until approved, and lets them delete it meanwhile', async () => {
    const mine = await call<Choice>('rep', 'POST', '/demo-review-choices', { kind: 'follow_up', label: 'Intro to partner' })
    expect(mine.json.data.approval).toMatchObject({ approved: false, canDelete: true })
    expect((await call('rep', 'POST', `/approval/review_choices/${mine.json.data.id}`, { approved: true })).status).toBe(403)
    expect((await call('admin', 'POST', `/approval/review_choices/${mine.json.data.id}`, { approved: true })).status).toBe(200)
    const second = await call<Choice>('rep', 'POST', '/demo-review-choices', { kind: 'follow_up', label: 'Send the API guide' })
    expect((await call('rep', 'DELETE', `/demo-review-choices/${second.json.data.id}`)).status).toBe(200)
    const actions = (await testDb.select().from(schema.auditEvents)).map((a) => a.action)
    for (const a of ['demo_review_choice.create', 'demo_review_choice.update', 'demo_review_choice.delete', 'demo_review_choice.reorder']) expect(actions).toContain(a)
  })
})
