import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { systemSettings, teams } from '../../../../drizzle/schema.js'
import {
  isPauseExempt,
  normalizeJobPauseSettings,
  pauseReason,
  type JobPauseReason,
  type JobPauseSettings,
  type JobPauseState,
} from '../../../shared/jobPause.js'
import { DEMO_TEAM_SLUG } from '../demo/ids.js'

// Admin → Scheduling's master pause (src/shared/jobPause.ts). Stored in
// system_settings and cached briefly, since every job tick reads it; a write
// from this process, Demo Data Generate/Remove and a restore clear the cache,
// and another instance's change shows up within the TTL.
const KEY = 'job_pause'
const CACHE_TTL_MS = 15_000
let cache: { state: JobPauseState; at: number } | null = null

async function demoDataPresent(): Promise<boolean> {
  const [row] = await db.select({ id: teams.id }).from(teams).where(eq(teams.slug, DEMO_TEAM_SLUG)).limit(1)
  return !!row
}

export async function getJobPauseState(): Promise<JobPauseState> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.state
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, KEY)).limit(1)
  const stored = normalizeJobPauseSettings(row?.value)
  const demo = await demoDataPresent()
  const state: JobPauseState = { ...stored, demoDataPresent: demo, pausedBy: pauseReason(stored, demo) }
  cache = { state, at: Date.now() }
  return state
}

export async function setJobPauseSettings(patch: { [K in keyof JobPauseSettings]?: JobPauseSettings[K] | undefined }, userId: string): Promise<{ before: JobPauseState; after: JobPauseState }> {
  cache = null
  const before = await getJobPauseState()
  const manual = patch.manual ?? before.manual
  const turnedOn = manual && !before.manual
  const value = {
    manual,
    autoInDemoMode: patch.autoInDemoMode ?? before.autoInDemoMode,
    manualSince: manual ? (turnedOn ? new Date().toISOString() : before.manualSince) : null,
    manualByUserId: manual ? (turnedOn ? userId : before.manualByUserId) : null,
  }
  await db.insert(systemSettings).values({ key: KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } })
  cache = null
  return { before, after: await getJobPauseState() }
}

// Why a scheduled tick of this job should be skipped right now; null to run.
// A failed read never pauses anything: the job's own error handling applies.
export async function jobPausedReason(jobKey: string): Promise<JobPauseReason | null> {
  if (isPauseExempt(jobKey)) return null
  try {
    return (await getJobPauseState()).pausedBy
  } catch {
    return null
  }
}

export function clearJobPauseCache(): void {
  cache = null
}
