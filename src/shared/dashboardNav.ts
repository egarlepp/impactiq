import { z } from 'zod'

// v1.527.0: a person's dashboard navigation choices, kept on the server so
// they follow the person to any browser (table `dashboard_nav_prefs`).
// Values are dashboard keys (`?tab=`); the client drops any key the person
// can no longer open, so the server only checks shape and size.

export const MAX_PINNED_DASHBOARDS = 5
export const MAX_FAVORITE_DASHBOARDS = 50
export const MAX_RECENT_DASHBOARDS = 6

const dashboardKey = z.string().regex(/^[A-Za-z_]{1,64}$/)

function uniqueList(max: number) {
  return z.array(dashboardKey).max(max).transform((keys) => Array.from(new Set(keys)))
}

export const dashboardNavPrefsSchema = z.object({
  pinned: uniqueList(MAX_PINNED_DASHBOARDS),
  favorites: uniqueList(MAX_FAVORITE_DASHBOARDS),
  recent: uniqueList(MAX_RECENT_DASHBOARDS),
})

export type DashboardNavPrefs = z.infer<typeof dashboardNavPrefsSchema>

export const EMPTY_DASHBOARD_NAV_PREFS: DashboardNavPrefs = { pinned: [], favorites: [], recent: [] }

// Move `key` to the front of the recent list, keeping it at most
// MAX_RECENT_DASHBOARDS long.
export function pushRecentDashboard(recent: readonly string[], key: string): string[] {
  return [key, ...recent.filter((k) => k !== key)].slice(0, MAX_RECENT_DASHBOARDS)
}

// Add or remove a pin. Adding past the limit leaves the list unchanged
// (the caller shows why); returns null in that case.
export function togglePinnedDashboard(pinned: readonly string[], key: string): string[] | null {
  if (pinned.includes(key)) return pinned.filter((k) => k !== key)
  if (pinned.length >= MAX_PINNED_DASHBOARDS) return null
  return [...pinned, key]
}

export function toggleFavoriteDashboard(favorites: readonly string[], key: string): string[] {
  if (favorites.includes(key)) return favorites.filter((k) => k !== key)
  return [...favorites, key].slice(0, MAX_FAVORITE_DASHBOARDS)
}
