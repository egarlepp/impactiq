// Demo Outcomes dashboard (routes/dashboards/demoOutcomes.ts, v1.596.0) against
// pglite: held demos roll up by deal with Won / Lost / open from the activity's
// snapshot or the pipeline snapshot, someone else's draft activity is never
// read, the record id never leaves the server, and a contributor is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { DemoOutcomes } from '../../../shared/demoOutcomes.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function get(query: string) {
  const res = await fetch(`${base}/api/dashboards/demo-outcomes?${query}`)
  return { status: res.status, json: await res.json() as { data: DemoOutcomes | null; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { demoOutcomesDashRoutes } = await import('./demoOutcomes.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', demoOutcomesDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const settings = await import('../../services/demos/settings.js')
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
  const ann = await mkUser('Ann', 'contributor')
  const lee = await mkUser('Lee', 'leader')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const activity = async (daysAgo: number, extra: Partial<typeof schema.activities.$inferInsert>) => {
    const start = new Date(Date.now() - daysAgo * DAY)
    const [a] = await testDb.insert(schema.activities).values({
      userId: ann.id, teamId: team!.id, title: 'Call', activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: '1', ...extra,
    }).returning()
    return a!
  }
  const demo = async (title: string, daysAgo: number, extra: Partial<typeof schema.demos.$inferInsert>) => {
    const at = new Date(Date.now() - daysAgo * DAY)
    const [d] = await testDb.insert(schema.demos).values({
      userId: ann.id, teamId: team!.id, title, scheduledStart: at, status: 'completed', disposition: 'completed',
      runStartedAt: at, runEndedAt: new Date(at.getTime() + 1_800_000), ...extra,
    }).returning()
    return d!
  }
  return { team: team!, ann, lee, activity, demo }
}

const pick = (key: string, category: string | null = null) => ({ choiceId: null, key, label: null, icon: null, iconColor: null, category })

describe('Demo Outcomes dashboard', () => {
  it('rolls held demos up by deal and splits Won, Lost and open', async () => {
    const { team, lee, activity, demo } = await seed()
    const won = oppId(); const lost = oppId(); const open = oppId(); const snap = oppId()
    // Won deal with two demos: the later one's assessment is the deal's.
    const a1 = await activity(20, { crmWhatType: 'Opportunity', crmWhatId: won, crmWhatName: 'Won deal', crmAccountName: 'Acme', acv: '1000', salesStage: 'Closed Won', crmIsClosed: true, crmIsWon: true })
    const a2 = await activity(10, { crmWhatType: 'Opportunity', crmWhatId: won, crmWhatName: 'Won deal', crmAccountName: 'Acme', acv: '1000', salesStage: 'Closed Won', crmIsClosed: true, crmIsWon: true })
    await demo('Won 1', 20, { activityId: a1.id, reviewAssessment: pick('gap_identified', 'gap') })
    await demo('Won 2', 10, { activityId: a2.id, reviewAssessment: pick('strong_fit', 'fit') })
    // Lost deal.
    const a3 = await activity(9, { crmWhatType: 'Opportunity', crmWhatId: lost, crmWhatName: 'Lost deal', acv: '400', salesStage: 'Closed Lost', crmIsClosed: true, crmIsWon: false })
    await demo('Lost', 9, { activityId: a3.id, reviewAssessment: pick('gap_identified', 'gap') })
    // Open deal that asked for an evaluation, with a Project logged since.
    const a4 = await activity(8, { crmWhatType: 'Opportunity', crmWhatId: open, crmWhatName: 'Open deal', acv: '700', salesStage: 'Evaluation' })
    await demo('Open', 8, { activityId: a4.id, reviewAssessment: pick('strong_fit', 'fit'), reviewNextStep: pick('eval_requested') })
    await activity(2, { crmWhatType: 'Opportunity', crmWhatId: open, crmWhatName: 'Open deal', crmRelatedId: 'a0X1', crmRelatedName: 'POC' })
    // No activity: the demo's own snapshot, closed per the pipeline snapshot.
    await demo('Snapshot', 7, { crmWhatType: 'Opportunity', crmWhatId: snap, crmWhatName: 'Snap deal', crmAmount: '50' })
    await testDb.insert(schema.crmOpportunityCoverage).values({ oppId: snap, stageName: 'Closed Won', isClosed: true, isWon: true, totalAcv: '300' })
    // A draft activity of someone else's is never read: held, no deal.
    const draft = await activity(6, { status: 'draft', crmWhatType: 'Opportunity', crmWhatId: oppId(), crmWhatName: 'Secret deal', acv: '9999' })
    await demo('Draft', 6, { activityId: draft.id })
    // Not held: left out entirely.
    await demo('No show', 5, { disposition: 'no_show', activityId: null })

    currentUserId = lee.id
    const r = await get(`teamId=${team.id}&weeks=12`)
    expect(r.status).toBe(200)
    const d = r.json.data!
    expect(d.totals).toMatchObject({ demosHeld: 6, demosWithoutDeal: 1, deals: 4, won: 2, lost: 1, open: 1, evalRequested: 1, evalStarted: 1 })
    // The demo's own amount wins over the pipeline snapshot's.
    expect(d.totals.acv).toEqual({ pipeline: 700, won: 1050, lost: 400 })
    expect(d.assessments.find((a) => a.key === 'fit')).toMatchObject({ deals: 2, won: 1, open: 1 })
    expect(d.assessments.find((a) => a.key === 'gap')).toMatchObject({ deals: 1, lost: 1 })
    expect(d.deals.find((x) => x.name === 'Won deal')).toMatchObject({ demos: 2, assessment: 'fit', outcome: 'won' })
    const body = JSON.stringify(r.json)
    for (const id of [won, lost, open, snap]) expect(body).not.toContain(id)
    expect(body).not.toContain('Secret deal')
  })

  it('refuses a contributor', async () => {
    const { team, ann } = await seed()
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}`)).status).toBe(403)
  })
})
