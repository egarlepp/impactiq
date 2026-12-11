import { eq } from 'drizzle-orm'
import { db as defaultDb, type Db } from '../../db/index.js'
import { systemSettings, teamWhatChangedSettings } from '../../../../drizzle/schema.js'
import {
  DEFAULT_WHAT_CHANGED, normalizeWhatChanged, type WhatChangedSettings,
} from '../../../shared/whatChanged.js'

// What Changed settings (src/shared/whatChanged.ts). App-wide in
// system_settings, cached briefly like Terminology; a team's own copy in
// team_what_changed_settings. Read by the dashboard panel and the weekly
// anomaly.found webhook scan.
const KEY = 'what_changed_settings'
const CACHE_TTL_MS = 30_000
let cache: { value: WhatChangedSettings; at: number } | null = null

type DbLike = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>

export async function getAppWhatChanged(dbx: DbLike = defaultDb): Promise<WhatChangedSettings> {
  if (dbx === defaultDb && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value
  try {
    const [row] = await dbx.select().from(systemSettings).where(eq(systemSettings.key, KEY)).limit(1)
    const value = normalizeWhatChanged(row?.value ?? DEFAULT_WHAT_CHANGED)
    if (dbx === defaultDb) cache = { value, at: Date.now() }
    return value
  } catch {
    return normalizeWhatChanged(DEFAULT_WHAT_CHANGED)
  }
}

export function clearWhatChangedCache(): void {
  cache = null
}

/** Saves the app-wide settings. The caller has already checked them (whatChangedProblems). */
export async function saveAppWhatChanged(value: WhatChangedSettings, dbx: DbLike = defaultDb): Promise<void> {
  await dbx.insert(systemSettings).values({ key: KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } })
  clearWhatChangedCache()
}

/** A team's own settings, or null when it uses the app-wide ones. */
export async function getTeamWhatChanged(teamId: string, dbx: DbLike = defaultDb): Promise<WhatChangedSettings | null> {
  const [row] = await dbx.select({ settings: teamWhatChangedSettings.settings })
    .from(teamWhatChangedSettings).where(eq(teamWhatChangedSettings.teamId, teamId)).limit(1)
  return row ? normalizeWhatChanged(row.settings) : null
}

export async function saveTeamWhatChanged(
  teamId: string, value: WhatChangedSettings, userId: string | null, dbx: DbLike = defaultDb,
): Promise<void> {
  await dbx.insert(teamWhatChangedSettings).values({ teamId, settings: value, updatedBy: userId })
    .onConflictDoUpdate({
      target: teamWhatChangedSettings.teamId,
      set: { settings: value, updatedBy: userId, updatedAt: new Date() },
    })
}

/** Removes a team's own settings; it uses the app-wide ones again. Answers whether a row was removed. */
export async function resetTeamWhatChanged(teamId: string, dbx: DbLike = defaultDb): Promise<boolean> {
  const gone = await dbx.delete(teamWhatChangedSettings)
    .where(eq(teamWhatChangedSettings.teamId, teamId))
    .returning({ teamId: teamWhatChangedSettings.teamId })
  return gone.length > 0
}

/**
 * The settings a scan of these teams runs with: one team uses its own copy
 * when it has one; several teams pooled (All Teams) always use the app-wide
 * settings, since no one team's choice should decide for the others.
 */
export async function resolveWhatChanged(
  teamIds: string[], dbx: DbLike = defaultDb,
): Promise<{ settings: WhatChangedSettings; teamCustom: boolean }> {
  if (teamIds.length === 1) {
    try {
      const own = await getTeamWhatChanged(teamIds[0]!, dbx)
      if (own) return { settings: own, teamCustom: true }
    } catch { /* fall back to the app-wide settings */ }
  }
  return { settings: await getAppWhatChanged(dbx), teamCustom: false }
}
