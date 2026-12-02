import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { systemSettings } from '../../../../drizzle/schema.js'
import { DEFAULT_DEMOS_SETTINGS, normalizeDemosSettings, type DemosSettings } from '../../../shared/demos.js'

// Admin → Integrations → Demo Settings (src/shared/demos.ts). Stored in
// system_settings like the other app-wide switches and cached briefly, since
// every Demos route will check it; a write from this process clears the
// cache, a restore or another instance's write shows up within the TTL.
const KEY_DEMOS = 'demos_settings'
const CACHE_TTL_MS = 30_000
let cache: { value: DemosSettings; at: number } | null = null

export async function getDemosSettings(): Promise<DemosSettings> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value
  try {
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, KEY_DEMOS)).limit(1)
    const value = normalizeDemosSettings(row?.value)
    cache = { value, at: Date.now() }
    return value
  } catch {
    return DEFAULT_DEMOS_SETTINGS
  }
}

export async function setDemosSettings(patch: Partial<DemosSettings>): Promise<{ before: DemosSettings; after: DemosSettings }> {
  cache = null
  const before = await getDemosSettings()
  const after = normalizeDemosSettings({ ...before, ...patch })
  await db.insert(systemSettings).values({ key: KEY_DEMOS, value: after })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: after, updatedAt: new Date() } })
  cache = { value: after, at: Date.now() }
  return { before, after }
}

export async function isDemosEnabled(): Promise<boolean> {
  return (await getDemosSettings()).enabled
}

export function clearDemosSettingsCache(): void {
  cache = null
}
