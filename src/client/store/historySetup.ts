import { useEffect, useSyncExternalStore } from 'react'
import { api } from '../lib/api.js'

// v1.533.0: whether History is set up (a historical import has brought in at
// least one event, GET /api/history/status). Until it is, My History is shown
// to App Admins only. Fetched once per page load and shared, like the Demos
// switch (store/demos.ts).
interface HistorySetupState {
  setUp: boolean
  // False until the first answer (or failure).
  settled: boolean
}

let current: HistorySetupState = { setUp: false, settled: false }
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

function publish(next: HistorySetupState) {
  current = next
  listeners.forEach((cb) => { cb() })
}

function ensureLoaded() {
  if (loading) return
  loading = api.get<{ setUp: boolean }>('/api/history/status')
    .then((res) => { publish({ setUp: res.data?.setUp === true, settled: true }) })
    // A failed read counts as not set up; the next page load asks again.
    .catch(() => { publish({ setUp: false, settled: true }) })
}

export function useHistorySetup(): HistorySetupState {
  useEffect(() => { ensureLoaded() }, [])
  return useSyncExternalStore(subscribe, () => current, () => current)
}
