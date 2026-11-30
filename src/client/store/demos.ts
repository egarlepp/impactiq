import { useEffect, useSyncExternalStore } from 'react'
import { api } from '../lib/api.js'
import { DEFAULT_DEMOS_SETTINGS, normalizeDemosSettings, type DemosSettings } from '../../shared/demos.js'

// Whether Demos is on (Admin → Demo Content → Demo Settings). Fetched once per
// page load and shared, like the terminology store; the admin page calls
// setDemosSettingsState() after a save so every screen updates at once.
let current: DemosSettings = DEFAULT_DEMOS_SETTINGS
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function setDemosSettingsState(next: DemosSettings) {
  current = normalizeDemosSettings(next)
  listeners.forEach((cb) => { cb() })
}

function ensureLoaded() {
  if (loading) return
  loading = api.get<DemosSettings>('/api/demos/settings').then((res) => {
    if (res.data) setDemosSettingsState(res.data)
    else loading = null
  }).catch(() => { loading = null })
}

export function useDemosSettings(): DemosSettings {
  useEffect(() => { ensureLoaded() }, [])
  return useSyncExternalStore(subscribe, () => current, () => current)
}

/** True while Demos is switched on for this install. */
export function useDemosEnabled(): boolean {
  return useDemosSettings().enabled
}
