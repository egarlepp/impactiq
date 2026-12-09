import { useEffect, useSyncExternalStore } from 'react'
import { api } from '../lib/api.js'
import type { StageOutcomeMap } from '../../shared/stageOutcomes.js'

// What each sales stage counts as (Admin → Activities and Rules → Sales
// Stages, src/shared/stageOutcomes.ts). Fetched once per page load and shared;
// the admin page calls setStageOutcomeMap() after a save so every screen
// updates at once. Until it loads, every deal follows the CRM's own flags.
let current: StageOutcomeMap = {}
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function setStageOutcomeMap(next: StageOutcomeMap) {
  current = next
  listeners.forEach((cb) => { cb() })
}

function ensureLoaded() {
  if (loading) return
  loading = api.get<StageOutcomeMap>('/api/crm/stage-outcomes').then((res) => {
    if (res.data) setStageOutcomeMap(res.data)
    else loading = null
  }).catch(() => { loading = null })
}

export function useStageOutcomes(): StageOutcomeMap {
  useEffect(() => { ensureLoaded() }, [])
  return useSyncExternalStore(subscribe, () => current, () => current)
}
