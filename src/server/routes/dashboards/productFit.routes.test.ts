// Product Fit and Revenue dashboard (routes/dashboards/productFit.ts, v1.600.0)
// against pglite: hours, deals and demo results roll up per product, a deal
// with two products counts under both and once in the totals, drafts and
// Cancelled deals are left out, no person or record id is sent, and a
// contributor is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { ProductFit } from '../../../shared/productFit.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

// Admin → Sales Stages with one stage set: Cancelled is counted nowhere.
vi.mock('../../services/crm/stageOutcomes.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/crm/stageOutcomes.js')>('../../services/crm/stageOutcomes.js')
  const { stageKey } = await import('../../../shared/stageOutcomes.js')
  return { ...actual, getStageOutcomeMap: async () => ({ [stageKey('Cancelled')]: 'cancelled' as const }) }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''
let settings: typeof import('../../services/demos/settings.js')

async function get(query: string) {
  const res = await fetch(`${base}/api/dashboards/product-fit?${query}`)
  return { status: res.status, json: await res.json() as { data: ProductFit | null; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { productFitDashRoutes } = await import('./productFit.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', productFitDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  settings = await import('../../services/demos/settings.js')
  await settings.setDemosSettings({ enabled: true })
})

const DAY = 86_400_000
const oppId = () => `006${crypto.randomUUID().slice(0, 12)}`

async function seed() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const mkUser = async (name: string, role: 'contributor' | 'leader') => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
    return u!
  }
  const ann = await mkUser('Ann Presenter', 'contributor')
  const lee = await mkUser('Lee', 'leader')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const product = async (name: string) => {
    const [p] = await testDb.insert(schema.products).values({ name: `${name} ${crypto.randomUUID().slice(0, 6)}` }).returning()
    return p!
  }
  const activity = async (productIds: string[], hours: string, extra: Partial<typeof schema.activities.$inferInsert> = {}) => {
    const start = new Date(Date.now() - 5 * DAY)
    const [a] = await testDb.insert(schema.activities).values({
      userId: ann.id, teamId: team!.id, title: 'Call', activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: hours, ...extra,
    }).returning()
    for (const productId of productIds) await testDb.insert(schema.activityProducts).values({ activityId: a!.id, productId })
    return a!
  }
  const demo = async (productIds: string[], extra: Partial<typeof schema.demos.$inferInsert> = {}) => {
    const at = new Date(Date.now() - 4 * DAY)
    const [d] = await testDb.insert(schema.demos).values({
      userId: ann.id, teamId: team!.id, title: 'Secret customer', scheduledStart: at, status: 'completed', disposition: 'completed',
      runStartedAt: at, runEndedAt: new Date(at.getTime() + 1_800_000), ...extra,
    }).returning()
    let position = 0
    for (const productId of productIds) await testDb.insert(schema.demoProducts).values({ demoId: d!.id, productId, position: position++ })
    return d!
  }
  return { team: team!, ann, lee, product, activity, demo }
}

const pick = (key: string, category: string) => ({ choiceId: null, key, label: null, icon: null, iconColor: null, category })
const opp = (id: string, extra: Partial<typeof schema.activities.$inferInsert>) => ({ crmWhatType: 'Opportunity' as const, crmWhatId: id, crmWhatName: 'Deal', ...extra })

describe('Product Fit and Revenue dashboard', () => {
  it('rolls hours, deals and demo results up per product', async () => {
    const { team, lee, product, activity, demo } = await seed()
    const vault = await product('Vault')
    const ledger = await product('Ledger')
    const won = oppId(); const open = oppId(); const dead = oppId()
    await activity([vault.id, ledger.id], '2', opp(won, { acv: '1000', salesStage: 'Closed Won', crmIsClosed: true, crmIsWon: true }))
    await activity([ledger.id], '1.5', opp(open, { acv: '300', salesStage: 'Evaluation' }))
    await activity([ledger.id], '1', opp(dead, { acv: '9999', salesStage: 'Cancelled', crmIsClosed: true, crmIsWon: false }))
    await activity([vault.id], '8', { status: 'draft', ...opp(oppId(), { acv: '5000' }) })
    const [card] = await testDb.insert(schema.demoCompetitorCards).values({ productId: null, position: 0, competitor: 'Rival Cloud' }).returning()
    await demo([vault.id], { reviewAssessment: pick('strong_fit', 'fit'), runState: { competitorIds: [card!.id] } })
    await demo([vault.id, ledger.id], { reviewAssessment: pick('gap_identified', 'gap') })
    await demo([ledger.id], { reviewAssessment: pick('gap_identified', 'gap') })
    await demo([ledger.id], { disposition: 'no_show', runStartedAt: null, runEndedAt: null })

    currentUserId = lee.id
    const r = await get(`teamId=${team.id}&weeks=12`)
    expect(r.status).toBe(200)
    const d = r.json.data!
    expect(d.demos).toBe(true)
    expect(d.totals.hours).toBe(4.5)
    expect(d.totals.activities).toBe(3)
    expect(d.totals.demosHeld).toBe(3)
    expect(d.totals.deals).toEqual({ open: 1, won: 1, lost: 0 })
    expect(d.totals.acv).toEqual({ pipeline: 300, won: 1000, lost: 0 })
    const v = d.products.find((p) => p.id === vault.id)!
    const l = d.products.find((p) => p.id === ledger.id)!
    expect(v).toMatchObject({ hours: 2, demos: 2, assessed: 2, fit: 1, gap: 1, topCompetitor: { name: 'Rival Cloud', demos: 1 } })
    expect(v.acv).toMatchObject({ pipeline: 0, won: 1000 })
    expect(l).toMatchObject({ hours: 4.5, demos: 2, assessed: 2, fit: 0, gap: 2 })
    expect(l.acv).toEqual({ pipeline: 300, won: 1000, lost: 0 })
    expect(d.mostGaps).toMatchObject({ gap: 2, assessed: 2 })
    const body = JSON.stringify(r.json)
    for (const hidden of ['Ann Presenter', 'Secret customer', won, open, dead]) expect(body).not.toContain(hidden)
  })

  it('leaves the demo figures out while Demos is off', async () => {
    const { team, lee, product, activity, demo } = await seed()
    const vault = await product('Vault')
    await activity([vault.id], '3')
    await demo([vault.id], { reviewAssessment: pick('strong_fit', 'fit') })
    await settings.setDemosSettings({ enabled: false })
    try {
      currentUserId = lee.id
      const d = (await get(`teamId=${team.id}&weeks=12`)).json.data!
      expect(d.demos).toBe(false)
      expect(d.products[0]).toMatchObject({ hours: 3, demos: 0 })
    } finally {
      await settings.setDemosSettings({ enabled: true })
    }
  })

  it('refuses a contributor', async () => {
    const { team, ann } = await seed()
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}`)).status).toBe(403)
  })
})
