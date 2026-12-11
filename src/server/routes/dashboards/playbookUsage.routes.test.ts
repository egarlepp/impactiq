// Playbook Usage dashboard (routes/dashboards/playbookUsage.ts, v1.599.0)
// against pglite: runs roll up by step and use case, an unapproved use case
// and another team's product are left out, no person, demo title or step note
// is sent, and a contributor is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { PlaybookUsage } from '../../../shared/playbookUsage.js'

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
  const res = await fetch(`${base}/api/dashboards/playbook-usage?${query}`)
  return { status: res.status, json: await res.json() as { data: PlaybookUsage | null; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { playbookUsageDashRoutes } = await import('./playbookUsage.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', playbookUsageDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const settings = await import('../../services/demos/settings.js')
  await settings.setDemosSettings({ enabled: true })
})

const DAY = 86_400_000

async function seed() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const mkUser = async (name: string, role: 'contributor' | 'leader') => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
    return u!
  }
  const ann = await mkUser('Ann Presenter', 'contributor')
  const lee = await mkUser('Lee', 'leader')
  const product = async (name: string, onTeam: boolean) => {
    const [p] = await testDb.insert(schema.products).values({ name: `${name} ${crypto.randomUUID().slice(0, 6)}` }).returning()
    if (onTeam) await testDb.insert(schema.productTeams).values({ productId: p!.id, teamId: team!.id })
    return p!
  }
  let position = 0
  const useCase = async (productId: string | null, title: string, approved = true) => {
    const [u] = await testDb.insert(schema.demoUseCases).values({ productId, position: position++, title, approvedAt: approved ? new Date() : null }).returning()
    return u!
  }
  const step = async (productId: string | null, useCaseId: string, title: string, minutes: number) => {
    const [s] = await testDb.insert(schema.demoSteps).values({ productId, useCaseId, position: position++, title, durationMinutes: minutes }).returning()
    return s!
  }
  const demo = async (daysAgo: number, extra: Partial<typeof schema.demos.$inferInsert>) => {
    const at = new Date(Date.now() - daysAgo * DAY)
    const [d] = await testDb.insert(schema.demos).values({
      userId: ann.id, teamId: team!.id, title: 'Secret customer', scheduledStart: at, status: 'completed', disposition: 'completed',
      runStartedAt: at, runEndedAt: new Date(at.getTime() + 1_800_000), ...extra,
    }).returning()
    return d!
  }
  return { team: team!, ann, lee, product, useCase, step, demo }
}

describe('Playbook Usage dashboard', () => {
  it('rolls runs up by step and use case without naming anyone', async () => {
    const { team, lee, product, useCase, step, demo } = await seed()
    const mine = await product('Vault', true)
    const theirs = await product('Elsewhere', false)
    const u1 = await useCase(mine.id, 'Stop the spread')
    const shared = await useCase(null, 'Shared story')
    const draft = await useCase(mine.id, 'Draft idea', false)
    const foreign = await useCase(theirs.id, 'Not ours')
    const s1 = await step(mine.id, u1.id, 'Policy builder', 4)
    const s2 = await step(mine.id, u1.id, 'Audit trail', 5)
    const [card] = await testDb.insert(schema.demoCompetitorCards).values({ productId: mine.id, position: 0, competitor: 'Rival Cloud' }).returning()

    await demo(10, { script: [{ useCaseId: u1.id, skipStepIds: [] }, { useCaseId: draft.id, skipStepIds: [] }], runState: { stepSeconds: { [s1.id]: 480 }, skippedStepIds: [s2.id], competitorIds: [card!.id], stepNotes: { [s1.id]: 'private note' } } })
    await demo(5, { runState: { stepSeconds: { [s1.id]: 420, [s2.id]: 300 }, skippedStepIds: [], competitorIds: [] } })
    // Planned, not run yet: scripted only.
    await demo(1, { status: 'planned', disposition: null, runStartedAt: null, runEndedAt: null, script: [{ useCaseId: shared.id, skipStepIds: [] }] })
    // Outside the window.
    await demo(200, { runState: { stepSeconds: { [s1.id]: 999 }, skippedStepIds: [], competitorIds: [] } })

    currentUserId = lee.id
    const r = await get(`teamId=${team.id}&weeks=12`)
    expect(r.status).toBe(200)
    const d = r.json.data!
    expect(d.totals).toMatchObject({ demosRun: 2, demosScripted: 2, stepsShown: 3, stepsSkipped: 1, stepsLong: 1, useCasesUnused: 0, competitorDemos: 1 })
    expect(d.useCases.map((u) => u.title).sort()).toEqual(['Shared story', 'Stop the spread'])
    expect(d.useCases.find((u) => u.id === u1.id)).toMatchObject({ scripted: 1, run: 2, stepsShown: 3, stepsSkipped: 1 })
    expect(d.useCases.find((u) => u.id === shared.id)).toMatchObject({ scripted: 1, run: 0, productName: null })
    expect(d.steps.find((s) => s.id === s1.id)).toMatchObject({ shown: 2, avgSeconds: 450, long: true })
    expect(d.competitors).toEqual([{ name: 'Rival Cloud', demos: 1 }])
    const body = JSON.stringify(r.json)
    for (const hidden of ['Ann Presenter', 'Secret customer', 'private note', 'Not ours', foreign.id]) expect(body).not.toContain(hidden)
  })

  it('refuses a contributor', async () => {
    const { team, ann } = await seed()
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}`)).status).toBe(403)
  })
})
