// Demos dashboard (routes/dashboards/demos.ts) against pglite: Demos must be
// on, contributors are refused, the per-person table and the leaders' scores
// are for the teams the caller leads only, and never the caller's own demo.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { DemoDashboard } from '../../../shared/demoDashboard.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let settings: typeof import('../../services/demos/settings.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function get(query: string) {
  const res = await fetch(`${base}/api/dashboards/demos?${query}`)
  return { status: res.status, json: await res.json() as { data: DemoDashboard | null; error: string | null; meta: Record<string, unknown> } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  settings = await import('../../services/demos/settings.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { demosDashRoutes } = await import('./demos.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', demosDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await settings.setDemosSettings({ enabled: true })
})

const DAY = 86_400_000
// An explicit window, 84 days back to 10 days ahead, so the planned demo is in it on any weekday.
const day = (offset: number): string => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)
const WINDOW = `start=${day(-84)}&end=${day(10)}`

async function seed() {
  const mkTeam = async () => (await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning())[0]!
  const team = await mkTeam()
  const other = await mkTeam()
  const mkUser = async (name: string, role: 'contributor' | 'leader', teamId = team.id) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId, userId: u!.id, role })
    return u!
  }
  const ann = await mkUser('Ann', 'contributor')
  const bob = await mkUser('Bob', 'contributor')
  const lee = await mkUser('Lee Leader', 'leader')
  const omar = await mkUser('Omar', 'contributor', other.id)
  const [p1] = await testDb.insert(schema.products).values({ name: `Alpha ${crypto.randomUUID()}` }).returning()
  const [p2] = await testDb.insert(schema.products).values({ name: `Beta ${crypto.randomUUID()}` }).returning()

  const demo = async (owner: { id: string }, opts: {
    daysAgo: number; ran?: boolean; disposition?: 'completed' | 'no_show' | 'cancelled'; fit?: boolean; score?: number; productIds?: string[]; teamId?: string; subtype?: string; template?: string
  }) => {
    const start = new Date(Date.now() - opts.daysAgo * DAY)
    const [d] = await testDb.insert(schema.demos).values({
      userId: owner.id, teamId: opts.teamId ?? team.id, title: 'Customer', scheduledStart: start, meetingMinutes: 60,
      status: opts.ran ? 'completed' : 'planned',
      runStartedAt: opts.ran ? start : null, runEndedAt: opts.ran ? new Date(start.getTime() + 45 * 60_000) : null,
      disposition: opts.disposition ?? null, reviewedAt: opts.disposition ? new Date() : null,
      reviewAssessment: opts.fit ? { choiceId: null, key: 'strong_fit', label: null, icon: 'CircleCheckBig', iconColor: '#059669', category: 'fit' } : null,
      subtypeName: opts.subtype ?? null, templateName: opts.template ?? null,
    }).returning()
    let position = 0
    for (const productId of opts.productIds ?? []) await testDb.insert(schema.demoProducts).values({ demoId: d!.id, productId, position: position++ })
    if (opts.score !== undefined) await testDb.insert(schema.demoAssessments).values({ demoId: d!.id, teamId: opts.teamId ?? team.id, source: 'upload', leaderScore: opts.score })
    return d!
  }
  await demo(ann, { daysAgo: 3, ran: true, disposition: 'completed', fit: true, score: 4, productIds: [p1!.id], subtype: 'First call', template: 'Standard' })
  await demo(ann, { daysAgo: 10, ran: true, disposition: 'completed', fit: true, score: 5, productIds: [p1!.id, p2!.id] })
  await demo(bob, { daysAgo: 5, disposition: 'no_show', productIds: [p2!.id] })
  await demo(bob, { daysAgo: -4 })
  await demo(lee, { daysAgo: 2, ran: true, score: 2, productIds: [p2!.id] })
  await demo(ann, { daysAgo: 200, ran: true, disposition: 'completed', fit: true })
  await demo(omar, { daysAgo: 1, ran: true, teamId: other.id })
  return { team, other, ann, bob, lee, omar, p1: p1!, p2: p2! }
}

describe('Demos dashboard', () => {
  it('rolls up the team in the window, with people and scores for its leader', async () => {
    const { team, ann, bob, lee } = await seed()
    currentUserId = lee.id
    const r = await get(`teamId=${team.id}&${WINDOW}`)
    expect(r.status).toBe(200)
    const d = r.json.data!
    // Five in the window: the one 200 days back and the other team's are out.
    expect(d.totals).toMatchObject({ demos: 5, held: 3, reviewed: 3, upcoming: 1, fromTemplate: 1, presentedMinutes: 135, avgPresentedMinutes: 45, avgPlannedMinutes: 60 })
    expect(d.dispositions.find((o) => o.key === 'completed')?.count).toBe(2)
    expect(d.dispositions.find((o) => o.key === 'no_show')?.count).toBe(1)
    expect(d.assessments.find((o) => o.key === 'fit')?.count).toBe(2)
    expect(d.products.map((p) => [p.name.split(' ')[0], p.demos, p.strongFit])).toEqual([['Beta', 3, 1], ['Alpha', 2, 2]])
    expect(d.subtypes[0]).toMatchObject({ name: 'First call', demos: 1 })
    const person = (id: string) => d.people!.find((p) => p.userId === id)!
    expect(person(ann.id)).toMatchObject({ demos: 2, held: 2, strongFit: 2, scored: 2, avgLeaderScore: 4.5 })
    expect(person(bob.id)).toMatchObject({ demos: 2, held: 0, scored: 0, avgLeaderScore: null })
    // The leader's own demo is counted, but its score is never sent back to them.
    expect(person(lee.id)).toMatchObject({ demos: 1, held: 1, scored: 0, avgLeaderScore: null })
  })

  it('narrows by person and by product', async () => {
    const { team, ann, lee, p1 } = await seed()
    currentUserId = lee.id
    const byPerson = await get(`teamId=${team.id}&${WINDOW}&userIds=${ann.id}`)
    expect(byPerson.json.data!.totals.demos).toBe(2)
    const byProduct = await get(`teamId=${team.id}&${WINDOW}&productIds=${p1.id}`)
    expect(byProduct.json.data!.totals.demos).toBe(2)
    expect(byProduct.json.data!.people!.map((p) => p.userId)).toEqual([ann.id])
  })

  it('refuses a contributor, and anyone outside the team', async () => {
    const { team, ann, omar } = await seed()
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}&${WINDOW}`)).status).toBe(403)
    currentUserId = omar.id
    expect((await get(`teamId=${team.id}&${WINDOW}`)).status).toBe(403)
  })

  it('gives totals but no people or scores to someone granted the dashboard who leads no team in view', async () => {
    const { team, ann } = await seed()
    await testDb.insert(schema.rolePermissions).values({ role: 'contributor', pageKey: 'dashboard.demos', hasAccess: true })
      .onConflictDoUpdate({ target: [schema.rolePermissions.role, schema.rolePermissions.pageKey], set: { hasAccess: true } })
    currentUserId = ann.id
    const r = await get(`teamId=${team.id}&${WINDOW}`)
    expect(r.status).toBe(200)
    expect(r.json.data!.totals.demos).toBe(5)
    expect(r.json.data!.people).toBeNull()
  })

  it('answers 409 while Demos is off', async () => {
    const { team, lee } = await seed()
    await settings.setDemosSettings({ enabled: false })
    currentUserId = lee.id
    const r = await get(`teamId=${team.id}&${WINDOW}`)
    expect(r.status).toBe(409)
    expect(r.json.error).toBe('errors.demos.disabled')
    await settings.setDemosSettings({ enabled: true })
  })
})
