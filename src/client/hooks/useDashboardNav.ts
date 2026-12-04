import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import {
  EMPTY_DASHBOARD_NAV_PREFS, MAX_PINNED_DASHBOARDS, pushRecentDashboard, toggleFavoriteDashboard,
  togglePinnedDashboard, type DashboardNavPrefs,
} from '../../shared/dashboardNav.js'

// v1.527.0: the person's pinned dashboard tabs, favorites and recently opened
// dashboards (GET/PUT /api/dashboards/nav-prefs). Lists are returned already
// filtered to `allowed`, so a dashboard the person lost access to (or that a
// switch hid) never shows; the stored row keeps it in case access returns.
export function useDashboardNav(allowed: ReadonlySet<string>) {
  const [prefs, setPrefs] = useState<DashboardNavPrefs>(EMPTY_DASHBOARD_NAV_PREFS)
  const prefsRef = useRef<DashboardNavPrefs>(EMPTY_DASHBOARD_NAV_PREFS)
  const loadedRef = useRef(false)
  const pendingRecent = useRef<string[]>([])

  const commit = useCallback((next: DashboardNavPrefs) => {
    prefsRef.current = next
    setPrefs(next)
    if (loadedRef.current) void api.put<DashboardNavPrefs>('/api/dashboards/nav-prefs', next)
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const res = await api.get<DashboardNavPrefs>('/api/dashboards/nav-prefs')
      if (cancelled) return
      let next = res.data ?? EMPTY_DASHBOARD_NAV_PREFS
      // Dashboards opened before the saved prefs arrived.
      for (const key of pendingRecent.current) next = { ...next, recent: pushRecentDashboard(next.recent, key) }
      const changed = pendingRecent.current.length > 0
      pendingRecent.current = []
      loadedRef.current = true
      prefsRef.current = next
      setPrefs(next)
      if (changed && res.data) void api.put<DashboardNavPrefs>('/api/dashboards/nav-prefs', next)
    })()
    return () => { cancelled = true }
  }, [])

  const togglePin = useCallback((key: string): boolean => {
    // Count only pins the person can still open toward the limit.
    const current = prefsRef.current
    const visiblePins = current.pinned.filter((k) => allowed.has(k))
    if (!visiblePins.includes(key) && visiblePins.length >= MAX_PINNED_DASHBOARDS) return false
    // Pins the person can no longer open are dropped once they change their
    // pins, so a hidden pin never holds one of the five slots.
    const next = togglePinnedDashboard(visiblePins, key)
    if (!next) return false
    commit({ ...current, pinned: next })
    return true
  }, [allowed, commit])

  const toggleFavorite = useCallback((key: string) => {
    const current = prefsRef.current
    commit({ ...current, favorites: toggleFavoriteDashboard(current.favorites, key) })
  }, [commit])

  const recordRecent = useCallback((key: string) => {
    if (!loadedRef.current) { pendingRecent.current = pushRecentDashboard(pendingRecent.current, key); return }
    const current = prefsRef.current
    if (current.recent[0] === key) return
    commit({ ...current, recent: pushRecentDashboard(current.recent, key) })
  }, [commit])

  const pinned = useMemo(() => prefs.pinned.filter((k) => allowed.has(k)), [prefs.pinned, allowed])
  const favorites = useMemo(() => prefs.favorites.filter((k) => allowed.has(k)), [prefs.favorites, allowed])
  const recent = useMemo(() => prefs.recent.filter((k) => allowed.has(k)), [prefs.recent, allowed])

  return {
    pinned, favorites, recent,
    canPinMore: pinned.length < MAX_PINNED_DASHBOARDS,
    togglePin, toggleFavorite, recordRecent,
  }
}
