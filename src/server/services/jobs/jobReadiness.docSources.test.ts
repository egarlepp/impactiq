// v1.553.0: doc_source_sync waits, shown as Not set up, until Demos is on and
// an enabled Documentation Source of the admin's own exists.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
const demosOn = vi.fn(async () => true)
vi.mock('../demos/settings.js', () => ({ isDemosEnabled: () => demosOn() }))

import { db } from '../../db/index.js'
import { docSources } from '../../../../drizzle/schema.js'
import { jobWaitingFor } from './jobReadiness.js'

beforeEach(async () => {
  demosOn.mockImplementation(async () => true)
  await db.delete(docSources)
})

describe('doc_source_sync readiness', () => {
  it('waits with no source, or only a Demo Data sample source', async () => {
    expect(await jobWaitingFor('doc_source_sync', 'none')).toBe('doc_sources')
    await db.insert(docSources).values({ name: '[Demo] Docs', location: 'https://example.com/docs', isSample: true })
    expect(await jobWaitingFor('doc_source_sync', 'none')).toBe('doc_sources')
  })

  it('waits for a turned-off source, and runs once one is enabled', async () => {
    const [row] = await db.insert(docSources).values({ name: 'Docs', location: 'acme/docs', enabled: false }).returning()
    expect(await jobWaitingFor('doc_source_sync', 'none')).toBe('doc_sources')
    await db.update(docSources).set({ enabled: true })
    expect(row).toBeDefined()
    expect(await jobWaitingFor('doc_source_sync', 'none')).toBeNull()
  })

  it('waits while Demos is off', async () => {
    await db.insert(docSources).values({ name: 'Docs', location: 'acme/docs' })
    demosOn.mockImplementation(async () => false)
    expect(await jobWaitingFor('doc_source_sync', 'none')).toBe('doc_sources')
  })
})
