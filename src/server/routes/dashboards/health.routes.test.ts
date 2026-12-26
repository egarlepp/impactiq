// Logging Compliance's "When Activities Are Entered" (routes/dashboards/health.ts,
// v1.630.1) against pglite: submitted activities only, never drafts.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { healthDashRoutes } = await import('./health.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/dashboards', healthDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('GET /api/dashboards/logging-entry-heatmap', () => {
  it('counts submitted activities and leaves drafts out', async () => {
    const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
    const [lee] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'lee@example.com', displayName: 'Lee' }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: lee!.id, role: 'leader' })
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 1 }).returning()
    const now = new Date()
    for (const status of ['submitted', 'submitted', 'draft'] as const) {
      await testDb.insert(schema.activities).values({
        userId: lee!.id, teamId: team!.id, title: 'Call', activityTypeId: type!.id, status,
        startDatetime: now, endDatetime: new Date(now.getTime() + 3_600_000), effortHours: '1',
      })
    }
    currentUserId = lee!.id
    const res = await fetch(`${base}/api/dashboards/logging-entry-heatmap?teamId=${team!.id}`)
    expect(res.status).toBe(200)
    const { data } = await res.json() as { data: { createdAt: string[] } }
    expect(data.createdAt).toHaveLength(2)
  })
})
