// Admin → Scheduling's master pause (v1.520.0): manual, or automatic while
// Demo Data is present; exempt jobs never pause.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

import { pauseReason, isPauseExempt, normalizeJobPauseSettings } from '../../../shared/jobPause.js'

describe('pauseReason', () => {
  it('manual wins, then Demo Mode when the auto switch is on', () => {
    expect(pauseReason({ manual: true, autoInDemoMode: true }, true)).toBe('manual')
    expect(pauseReason({ manual: false, autoInDemoMode: true }, true)).toBe('demo_mode')
    expect(pauseReason({ manual: false, autoInDemoMode: false }, true)).toBeNull()
    expect(pauseReason({ manual: false, autoInDemoMode: true }, false)).toBeNull()
  })

  it('defaults to the automatic pause on', () => {
    expect(normalizeJobPauseSettings(undefined)).toMatchObject({ manual: false, autoInDemoMode: true })
  })

  it('keeps housekeeping, restarts, password expiry and CriteriaIQ running', () => {
    for (const k of ['sync_audit_cull', 'restart_scheduler', 'password_expiry_enforcement', 'refresh_criteriaiq_projects']) expect(isPauseExempt(k)).toBe(true)
    for (const k of ['writeback_worker', 'hubspot_writeback_worker', 'doc_source_sync', 'notification_sweep']) expect(isPauseExempt(k)).toBe(false)
  })
})

describe('jobPausedReason', () => {
  beforeEach(async () => {
    const { db } = await import('../../db/index.js')
    const { systemSettings, teams } = await import('../../../../drizzle/schema.js')
    await db.delete(systemSettings)
    await db.delete(teams)
    const { clearJobPauseCache } = await import('./jobPause.js')
    clearJobPauseCache()
  })

  it('runs with no settings and no Demo Data', async () => {
    const { jobPausedReason } = await import('./jobPause.js')
    expect(await jobPausedReason('writeback_worker')).toBeNull()
  })

  it('pauses automatically while the demo team exists, except exempt jobs', async () => {
    const { db } = await import('../../db/index.js')
    const { teams } = await import('../../../../drizzle/schema.js')
    const { DEMO_TEAM_SLUG } = await import('../demo/ids.js')
    await db.insert(teams).values({ name: '[Demo] Sales Engineering', slug: DEMO_TEAM_SLUG })
    const { jobPausedReason } = await import('./jobPause.js')
    expect(await jobPausedReason('writeback_worker')).toBe('demo_mode')
    expect(await jobPausedReason('refresh_criteriaiq_projects')).toBeNull()
  })

  it('pauses by hand and records who and when', async () => {
    const u = { id: '00000000-0000-4000-8000-000000000001' }
    const { setJobPauseSettings, jobPausedReason } = await import('./jobPause.js')
    const { after } = await setJobPauseSettings({ manual: true }, u.id)
    expect(after.pausedBy).toBe('manual')
    expect(after.manualByUserId).toBe(u.id)
    expect(after.manualSince).not.toBeNull()
    expect(await jobPausedReason('doc_source_sync')).toBe('manual')
    const resumed = await setJobPauseSettings({ manual: false }, u.id)
    expect(resumed.after.pausedBy).toBeNull()
    expect(resumed.after.manualSince).toBeNull()
  })
})
