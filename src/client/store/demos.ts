import { useEffect, useSyncExternalStore } from 'react'
import { api } from '../lib/api.js'
import { DEFAULT_DEMOS_SETTINGS, normalizeDemosSettings, type DemosSettings } from '../../shared/demos.js'

// Whether Demos is on (Admin → Integrations → Demo Settings). Fetched once per
// page load and shared, like the terminology store; the admin page calls
// setDemosSettingsState() after a save so every screen updates at once.
let current: DemosSettings = DEFAULT_DEMOS_SETTINGS
// False until the first answer (or failure), so a deep link to a Demos page
// isn't bounced away while the switch is still unknown.
let settled = false
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function setDemosSettingsState(next: DemosSettings) {
  current = normalizeDemosSettings(next)
  settled = true
  listeners.forEach((cb) => { cb() })
}

function markFailed() {
  loading = null
  settled = true
  listeners.forEach((cb) => { cb() })
}

function ensureLoaded() {
  if (loading) return
  loading = api.get<DemosSettings>('/api/demos/settings').then((res) => {
    if (res.data) setDemosSettingsState(res.data)
    else markFailed()
  }).catch(markFailed)
}

export function useDemosSettings(): DemosSettings {
  useEffect(() => { ensureLoaded() }, [])
  return useSyncExternalStore(subscribe, () => current, () => current)
}

/** True while Demos is switched on for this install. */
export function useDemosEnabled(): boolean {
  return useDemosSettings().enabled
}

/** True once the switch has been read (or the read failed, which counts as off). */
export function useDemosSettled(): boolean {
  useEffect(() => { ensureLoaded() }, [])
  return useSyncExternalStore(subscribe, () => settled, () => settled)
}
