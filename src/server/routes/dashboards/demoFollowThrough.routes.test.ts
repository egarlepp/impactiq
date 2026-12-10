// Demo Follow-Through dashboard (routes/dashboards/demoFollowThrough.ts,
// v1.597.0) against pglite: open follow-ups, demos waiting for a review and
// held demos with no transcript are listed, done and old ones are not, a
// presenter is named and a missing transcript told only to the team's leaders
// and the presenter, and a contributor is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { FollowThroughData } from '../../../shared/demoFollowThrough.js'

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
  const res = await fetch(`${base}/api/dashboards/demo-follow-through?${query}`)
  return { status: res.status, json: await res.json() as { data: FollowThroughData | null; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { demoFollowThroughDashRoutes } = await import('./demoFollowThrough.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', demoFollowThroughDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const settings = await import('../../services/demos/settings.js')
  await settings.setDemosSettings({ enabled: true })
})

const DAY = 86_400_000

async function mkTeam() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  return team!
}
async function mkUser(name: string) {
  const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
  return u!
}
const join = (teamId: string, userId: string, role: 'contributor' | 'leader') => testDb.insert(schema.teamMembers).values({ teamId, userId, role })

async function demo(teamId: string, userId: string, title: string, daysAgo: number, extra: Partial<typeof schema.demos.$inferInsert> = {}) {
  const at = new Date(Date.now() - daysAgo * DAY)
  const [d] = await testDb.insert(schema.demos).values({
    userId, teamId, title, scheduledStart: at, status: 'completed', disposition: 'completed',
    runStartedAt: at, runEndedAt: new Date(at.getTime() + 1_800_000), ...extra,
  }).returning()
  return d!
}
const followUp = (text: string, done: boolean, due: string | null) => ({ id: crypto.randomUUID(), text, done, due })

describe('Demo Follow-Through dashboard', () => {
  it('lists what is open and leaves out what is done or old', async () => {
    const team = await mkTeam()
    const ann = await mkUser('Ann'); await join(team.id, ann.id, 'contributor')
    const lee = await mkUser('Lee'); await join(team.id, lee.id, 'leader')
    // Reviewed, transcript kept: only its open follow-up is listed.
    const kept = await demo(team.id, ann.id, 'Kept', 10, { followUps: [followUp('Send the pricing', false, '2020-01-01'), followUp('Share the deck', true, null)] })
    await testDb.insert(schema.demoTranscripts).values({ demoId: kept.id, kind: 'paste', body: 'hello', chars: 5 })
    // Reviewed, nothing attached: a missing transcript.
    await demo(team.id, ann.id, 'Bare', 8)
    // Run ended, no review yet: needs review, and a missing transcript.
    await demo(team.id, ann.id, 'Unreviewed', 3, { status: 'in_progress', disposition: null })
    // A no-show has no call to attach.
    await demo(team.id, ann.id, 'No show', 4, { disposition: 'no_show', runStartedAt: null, runEndedAt: null })
    // Older than the look-back, and an abandoned one: left out.
    await demo(team.id, ann.id, 'Old', 400, { followUps: [followUp('Ancient', false, null)] })
    await demo(team.id, ann.id, 'Dropped', 2, { status: 'abandoned', disposition: null, followUps: [followUp('Never mind', false, null)] })

    currentUserId = lee.id
    const r = await get(`teamId=${team.id}`)
    expect(r.status).toBe(200)
    const d = r.json.data!
    const of = (kind: string) => d.items.filter((i) => i.kind === kind).map((i) => i.demoTitle).sort()
    expect(of('follow_up')).toEqual(['Kept'])
    expect(of('needs_review')).toEqual(['Unreviewed'])
    expect(of('no_transcript')).toEqual(['Bare', 'Unreviewed'])
    expect(d.followUps).toEqual({ total: 2, done: 1 })
    expect(d.transcripts).toBe(true)
    expect(d.items.find((i) => i.kind === 'follow_up')).toMatchObject({ text: 'Send the pricing', due: '2020-01-01', ownerName: 'Ann', isOwner: false })
    expect(JSON.stringify(r.json)).not.toContain('hello')
  })

  it('names the presenter and reports a missing transcript only to a leader of that team', async () => {
    const home = await mkTeam()
    const other = await mkTeam()
    const ann = await mkUser('Ann'); await join(other.id, ann.id, 'contributor')
    // Lee leads the home team and is a plain member of the other one.
    const lee = await mkUser('Lee'); await join(home.id, lee.id, 'leader'); await join(other.id, lee.id, 'contributor')
    await demo(other.id, ann.id, 'Theirs', 5, { followUps: [followUp('Call back', false, null)] })
    await demo(other.id, lee.id, 'Mine', 5)

    currentUserId = lee.id
    const r = await get(`teamId=${other.id}`)
    expect(r.status).toBe(200)
    const items = r.json.data!.items
    expect(items.find((i) => i.demoTitle === 'Theirs' && i.kind === 'follow_up')).toMatchObject({ ownerName: null, isOwner: false })
    expect(items.some((i) => i.demoTitle === 'Theirs' && i.kind === 'no_transcript')).toBe(false)
    expect(items.find((i) => i.demoTitle === 'Mine' && i.kind === 'no_transcript')).toMatchObject({ ownerName: 'Lee', isOwner: true })
  })

  it('refuses a contributor', async () => {
    const team = await mkTeam()
    const ann = await mkUser('Ann'); await join(team.id, ann.id, 'contributor')
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}`)).status).toBe(403)
  })
})
