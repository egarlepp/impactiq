// Orphaned Demos dashboard (routes/dashboards/demos.ts, v1.545.0) against pglite:
// demos with a deleted activity, or whose record the nightly check flagged, are
// listed for the team's leader; someone else's draft activity is never read, the
// deleted activity's title goes to the owner only, and a contributor is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import { and, eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { DemoOrphans } from '../../../shared/demoOrphans.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let linkHealth: typeof import('../../services/demos/crmLinkHealth.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function get(query: string) {
  const res = await fetch(`${base}/api/dashboards/demos-orphaned?${query}`)
  return { status: res.status, json: await res.json() as { data: DemoOrphans | null; error: string | null } }
}

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  linkHealth = await import('../../services/demos/crmLinkHealth.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { demosDashRoutes } = await import('./demos.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', demosDashRoutes)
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
  const ann = await mkUser('Ann', 'contributor')
  const lee = await mkUser('Lee', 'leader')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
  const activity = async (extra: Partial<typeof schema.activities.$inferInsert>) => {
    const start = new Date(Date.now() + 3 * DAY)
    const [a] = await testDb.insert(schema.activities).values({
      userId: ann.id, teamId: team!.id, title: 'Call', activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: '1', ...extra,
    }).returning()
    return a!
  }
  const demo = async (title: string, extra: Partial<typeof schema.demos.$inferInsert>) => {
    const [d] = await testDb.insert(schema.demos).values({ userId: ann.id, teamId: team!.id, title, scheduledStart: new Date(Date.now() + 3 * DAY), ...extra }).returning()
    return d!
  }
  const oppGone = `006${crypto.randomUUID().slice(0, 12)}`
  const opp = `006${crypto.randomUUID().slice(0, 12)}`
  // 1. Activity deleted, record kept as the demo's snapshot.
  await demo('Deleted activity', {
    activityDeletedAt: new Date(), deletedActivityTitle: 'Private title', deletedActivityStart: new Date(),
    crmWhatType: 'Opportunity', crmWhatId: opp, crmWhatName: 'Acme renewal',
  })
  // 2. Submitted activity whose Opportunity the nightly check flagged.
  const flagged = await activity({ crmWhatType: 'Opportunity', crmWhatId: oppGone, crmWhatName: 'Gone deal', crmWhatDeleted: true })
  await demo('Record gone', { activityId: flagged.id })
  // 3. The same, but a draft: a leader never reads it.
  const draft = await activity({ status: 'draft', crmWhatType: 'Opportunity', crmWhatId: oppGone, crmWhatName: 'Gone deal', crmWhatDeleted: true })
  await demo('Draft record gone', { activityId: draft.id })
  // 4. No activity, snapshot only: flagged through the job helper.
  await demo('Snapshot gone', { crmWhatType: 'Account', crmWhatId: oppGone, crmWhatName: 'Gone account' })
  // 5. Healthy.
  const ok = await activity({ crmWhatType: 'Opportunity', crmWhatId: opp, crmWhatName: 'Fine' })
  await demo('Healthy', { activityId: ok.id })
  return { team: team!, ann, lee, oppGone }
}

describe('Orphaned Demos dashboard', () => {
  it('lists deleted activities and deleted records, never a draft, titles for the owner only', async () => {
    const { team, ann, lee, oppGone } = await seed()
    await linkHealth.writeDemoWhatFlags([{ id: oppGone, deleted: true }])
    currentUserId = lee.id
    const r = await get(`teamId=${team.id}`)
    expect(r.status).toBe(200)
    const rows = r.json.data!.rows
    expect(rows.map((x) => x.title).sort()).toEqual(['Deleted activity', 'Record gone', 'Snapshot gone'])
    const byTitle = (t: string) => rows.find((x) => x.title === t)!
    expect(byTitle('Deleted activity')).toMatchObject({ reasons: ['activity_deleted'], record: { type: 'Opportunity', name: 'Acme renewal' } })
    expect(byTitle('Deleted activity').deletedActivity?.title).toBeNull()
    expect(byTitle('Record gone')).toMatchObject({ reasons: ['record_deleted'], record: { name: 'Gone deal' }, deletedActivity: null })
    expect(byTitle('Snapshot gone')).toMatchObject({ reasons: ['record_deleted'], record: { type: 'Account' } })
    expect(r.json.data!.totals).toMatchObject({ demos: 3, activityDeleted: 1, recordDeleted: 2, upcoming: 3 })
    expect(JSON.stringify(r.json)).not.toContain(oppGone)

    // The owner (granted the dashboard) sees the deleted activity's title, and their own draft.
    await testDb.insert(schema.rolePermissions).values({ role: 'contributor', pageKey: 'dashboard.demosOrphaned', hasAccess: true })
      .onConflictDoUpdate({ target: [schema.rolePermissions.role, schema.rolePermissions.pageKey], set: { hasAccess: true } })
    currentUserId = ann.id
    const own = (await get(`teamId=${team.id}`)).json.data!.rows
    expect(own.find((x) => x.title === 'Deleted activity')!.deletedActivity?.title).toBe('Private title')
    expect(own.map((x) => x.title)).toContain('Draft record gone')
    await testDb.update(schema.rolePermissions).set({ hasAccess: false })
      .where(and(eq(schema.rolePermissions.role, 'contributor'), eq(schema.rolePermissions.pageKey, 'dashboard.demosOrphaned')))
  })

  it('clears a snapshot flag once the check finds the record again', async () => {
    const { team, lee, oppGone } = await seed()
    await linkHealth.writeDemoWhatFlags([{ id: oppGone, deleted: true }])
    await linkHealth.writeDemoWhatFlags([{ id: oppGone, deleted: false }])
    currentUserId = lee.id
    const rows = (await get(`teamId=${team.id}`)).json.data!.rows
    expect(rows.map((x) => x.title)).not.toContain('Snapshot gone')
  })

  it('lists a demo whose Opportunity\'s Account was deleted (v1.549.0), only while it reads an Opportunity', async () => {
    const { team, lee } = await seed()
    const [type] = await testDb.select().from(schema.teamActivityTypes).where(eq(schema.teamActivityTypes.teamId, team.id))
    const acct = `001${crypto.randomUUID().slice(0, 12)}`
    const start = new Date(Date.now() + 3 * DAY)
    const [a] = await testDb.insert(schema.activities).values({
      userId: lee.id, teamId: team.id, title: 'Call', activityTypeId: type!.id, status: 'submitted',
      startDatetime: start, endDatetime: new Date(start.getTime() + 3_600_000), effortHours: '1',
      crmWhatType: 'Opportunity', crmWhatId: `006${crypto.randomUUID().slice(0, 12)}`, crmWhatName: 'Live deal',
      crmAccountId: acct, crmAccountName: 'Gone Co',
    }).returning()
    await testDb.insert(schema.demos).values({ userId: lee.id, teamId: team.id, title: 'Account gone', activityId: a!.id, scheduledStart: start })
    // A stale flag on a demo that now reads an Account: not listed.
    await testDb.insert(schema.demos).values({
      userId: lee.id, teamId: team.id, title: 'Reads an Account', scheduledStart: start,
      crmWhatType: 'Account', crmWhatId: `001${crypto.randomUUID().slice(0, 12)}`, crmWhatName: 'Fine Co', crmAccountDeleted: true,
    })
    await linkHealth.writeDemoAccountFlags([{ id: acct, deleted: true }])
    currentUserId = lee.id
    const r = (await get(`teamId=${team.id}`)).json
    const rows = r.data!.rows
    expect(rows.map((x) => x.title)).not.toContain('Reads an Account')
    expect(rows.find((x) => x.title === 'Account gone')).toMatchObject({
      reasons: ['account_deleted'], record: { type: 'Opportunity', name: 'Live deal', accountName: 'Gone Co' },
    })
    expect(JSON.stringify(r)).not.toContain(acct)
  })

  it('refuses a contributor', async () => {
    const { team, ann } = await seed()
    currentUserId = ann.id
    expect((await get(`teamId=${team.id}`)).status).toBe(403)
  })
})
