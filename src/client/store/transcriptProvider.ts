import { useEffect, useSyncExternalStore } from 'react'
import { api } from '../lib/api.js'
import { applyTranscriptWording } from '../i18n/index.js'
import { DEFAULT_TRANSCRIPT_PROVIDER, isTranscriptProviderId, type TranscriptProviderId } from '../../shared/transcriptProvider.js'

// Which call transcript provider the install uses (Admin → Integrations →
// Call Transcripts). Fetched once per page load and shared by every
// component; the admin card calls setTranscriptProviderState() after a
// change. Until the fetch answers, the default applies, matching the server.
let current: TranscriptProviderId = DEFAULT_TRANSCRIPT_PROVIDER
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function setTranscriptProviderState(next: TranscriptProviderId) {
  current = next
  applyTranscriptWording(next)
  listeners.forEach((cb) => { cb() })
}

function ensureLoaded() {
  if (loading) return
  loading = api.get<{ provider: unknown }>('/api/gong/provider').then((res) => {
    if (res.data && isTranscriptProviderId(res.data.provider)) setTranscriptProviderState(res.data.provider)
    else loading = null
  }).catch(() => { loading = null })
}

export function useTranscriptProvider(): TranscriptProviderId {
  useEffect(() => { ensureLoaded() }, [])
  return useSyncExternalStore(subscribe, () => current, () => current)
}
