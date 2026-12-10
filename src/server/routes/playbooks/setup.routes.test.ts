// Playbooks → Setup Guide counts (v1.589.0), against pglite.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { PlaybookSetupStatus } from '../../../shared/playbookSetup.js'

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
const ids = { vault: '', review: '', draft: '' }

async function setup(): Promise<PlaybookSetupStatus> {
  const res = await fetch(`${base}/api/playbooks/setup`)
  return ((await res.json()) as { data: PlaybookSetupStatus }).data
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Sales Engineering', slug: 'se' }).returning()
  const [vault] = await testDb.insert(schema.products).values({ name: 'Acme Vault', demoStatus: 'published' }).returning()
  const [review] = await testDb.insert(schema.products).values({ name: 'Access Review', demoStatus: 'published' }).returning()
  const [draft] = await testDb.insert(schema.products).values({ name: 'Data Classifier' }).returning()
  await testDb.insert(schema.products).values({ name: 'Old Thing', demoStatus: 'retired' })
  ids.vault = vault!.id
  ids.review = review!.id
  ids.draft = draft!.id
  await testDb.insert(schema.productTeams).values([{ productId: vault!.id, teamId: team!.id }, { productId: review!.id, teamId: team!.id }])
  const [useCase] = await testDb.insert(schema.demoUseCases).values({ productId: vault!.id, position: 0, title: 'Find risky access' }).returning()
  await testDb.insert(schema.demoSteps).values([
    { productId: vault!.id, useCaseId: useCase!.id, position: 0, title: 'Open the dashboard', durationMinutes: 5 },
    { productId: vault!.id, useCaseId: useCase!.id, position: 1, title: 'Drill in', durationMinutes: 5 },
    // Waiting for approval: not counted.
    { productId: vault!.id, useCaseId: useCase!.id, position: 2, title: 'Unapproved', durationMinutes: 5, approvedAt: null },
  ])
  const [pain] = await testDb.insert(schema.demoPains).values({ label: 'Audits take weeks', allProducts: false }).returning()
  await testDb.insert(schema.demoPainProducts).values({ painId: pain!.id, productId: review!.id })
  await testDb.insert(schema.demoPains).values({ label: 'Too many tools' })
  await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1, isDemoType: true })
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { playbookSetupRoutes } = await import('./setup.js')
  const app = express()
  app.use('/api/playbooks', playbookSetupRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('GET /api/playbooks/setup', () => {
  it('lists active, not retired products with their teams, A to Z', async () => {
    const s = await setup()
    expect(s.demosEnabled).toBe(true)
    expect(s.demoTypeCount).toBe(1)
    expect(s.products.map((p) => [p.name, p.demoStatus, p.teamCount])).toEqual([
      ['Access Review', 'published', 1], ['Acme Vault', 'published', 1], ['Data Classifier', 'draft', 0],
    ])
  })

  it('counts approved content per product and what is kept for All products', async () => {
    const s = await setup()
    const vault = s.products.find((p) => p.id === ids.vault)!
    const review = s.products.find((p) => p.id === ids.review)!
    expect(vault.own).toMatchObject({ useCases: 1, steps: 2, pains: 0 })
    expect(review.own).toMatchObject({ useCases: 0, steps: 0, pains: 1 })
    expect(s.shared.pains).toBe(1)
    expect(s.totals).toMatchObject({ steps: 2, pains: 2, useCases: 1 })
  })

  it('includes the starter content every install ships with', async () => {
    const s = await setup()
    expect(s.personas).toBeGreaterThan(0)
    expect(s.totals.openQuestions).toBeGreaterThan(0)
    expect(s.shared.openQuestions).toBe(s.totals.openQuestions)
    expect(s.reviewChoices.assessment).toBeGreaterThan(0)
    expect(s.reviewChoices.sentiment).toBeGreaterThan(0)
    expect(s.reviewChoices.followUp).toBeGreaterThan(0)
  })
})
