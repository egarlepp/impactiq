// Deleting a nudge rule that someone dismissed or snoozed (v1.641.0), against pglite. The dismissal's
// foreign key used to refuse the delete, so the admin's click failed.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
vi.mock('../../services/audit/log.js', () => ({ logAudit: async () => {} }))

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let server: Server
let userId = ''

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const { rulesRoutes } = await import('./rules.js')
  const app = express()
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: userId }; next() })
  app.use('/api/admin', rulesRoutes)
  server = app.listen(0)
})
afterAll(() => { server.close() })

describe('DELETE nudge rule', () => {
  it('deletes a rule someone dismissed, and the dismissal with it', async () => {
    const [team] = await testDb.insert(schema.teams).values({ name: 'Acme SE', slug: 'acme-se' }).returning()
    const [user] = await testDb.insert(schema.users).values({ oktaId: 'okta-1', email: 'a@example.com', displayName: 'A', isAppAdmin: true }).returning()
    userId = user!.id
    const [rule] = await testDb.insert(schema.nudgeRules).values({
      teamId: team!.id, name: 'Nothing logged', triggerType: 'no_activity_days', triggerConfig: { days: 5 }, messageTemplate: 'x',
    }).returning()
    await testDb.insert(schema.nudgeRuleTeams).values({ nudgeRuleId: rule!.id, teamId: team!.id })
    await testDb.insert(schema.nudgeDismissals).values({ userId, nudgeRuleId: rule!.id })

    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/teams/${team!.id}/nudge-rules/${rule!.id}`, { method: 'DELETE' })

    expect(res.status).toBe(200)
    expect(await testDb.select().from(schema.nudgeRules)).toEqual([])
    expect(await testDb.select().from(schema.nudgeDismissals)).toEqual([])
  })
})
