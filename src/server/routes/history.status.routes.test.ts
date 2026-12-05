// v1.533.0: GET /api/history/status says whether History is set up, which
// decides whether My History shows in the sidebar for anyone but App Admins.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

vi.mock('../middleware/auth.js', async () => {
  const actual = await vi.importActual<typeof import('../middleware/auth.js')>('../middleware/auth.js')
  return {
    ...actual,
    requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      (req as unknown as { user: { id: string } }).user = { id: '00000000-0000-0000-0000-000000000001' }
      next()
    },
  }
})

let app: express.Express

beforeAll(async () => {
  const { historyRouter } = await import('./history.js')
  app = express()
  app.use('/api/history', historyRouter)
})

async function getStatus(): Promise<{ status: number; body: { data: { setUp: boolean } } }> {
  const server = app.listen(0)
  try {
    const { port } = server.address() as AddressInfo
    const res = await fetch(`http://127.0.0.1:${port}/api/history/status`)
    return { status: res.status, body: (await res.json()) as { data: { setUp: boolean } } }
  } finally {
    server.close()
  }
}

describe('GET /api/history/status', () => {
  it('is not set up before any historical event is imported, and set up after', async () => {
    const before = await getStatus()
    expect(before.status).toBe(200)
    expect(before.body.data.setUp).toBe(false)

    const { db } = await import('../db/index.js')
    const { crmHistoricalEvents } = await import('../../../drizzle/schema.js')
    await db.insert(crmHistoricalEvents).values({ crmEventId: '00U000000000001', subject: 'Discovery' })

    const after = await getStatus()
    expect(after.body.data.setUp).toBe(true)
  })
})
