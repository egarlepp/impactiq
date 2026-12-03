import type { GranolaCheck, GranolaConnectionSummary } from '../../../shared/granola.js'
import { clearGranolaTranscripts } from '../gong/transcripts.js'
import { GranolaError, granolaRequest } from './client.js'
import { clearGranolaConfig, getGranolaConfig, saveGranolaCheck, saveGranolaSettings } from './config.js'
import { clearGranolaIndex, getGranolaIndexStatus, pickGranolaNotePage } from './notes.js'

export async function getGranolaConnectionSummary(): Promise<GranolaConnectionSummary> {
  const cfg = await getGranolaConfig()
  const index = await getGranolaIndexStatus()
  return {
    configured: cfg !== null,
    keyHint: cfg ? cfg.apiKey.slice(-4) : null,
    autoLink: cfg?.autoLink ?? true,
    lastCheck: cfg?.lastCheck ?? null,
    indexedNotes: index.indexedNotes,
    lastIndexedAt: index.lastIndexedAt,
  }
}

// Lists one note with the key, then tries that note's transcript. Reads
// only. `apiKey` checks a key that isn't saved yet.
export async function checkGranolaAccess(apiKey?: string, now: Date = new Date()): Promise<GranolaCheck> {
  const opts = apiKey ? { apiKey } : {}
  const list = await granolaRequest('/v1/notes', { ...opts, query: { page_size: '1' } })
  const first = pickGranolaNotePage(list.body).notes.find((n) => !n.deleted)
  let transcripts: boolean | null = null
  if (first) {
    const t = await granolaRequest(`/v1/notes/${first.noteId}/transcript`, { ...opts, query: { page_size: '1' }, allowStatuses: [403, 404] })
    // 404: no transcript for that note, which says nothing about access.
    transcripts = t.status === 403 ? false : t.status === 404 ? null : true
  }
  return { checkedAt: now.toISOString(), ok: true, transcripts }
}

// A new key is tried against Granola before it is saved; a refused key is
// never stored.
export async function saveGranolaConnection(patch: { apiKey?: string | undefined; autoLink?: boolean | undefined }): Promise<void> {
  let check: GranolaCheck | null = null
  if (patch.apiKey) check = await checkGranolaAccess(patch.apiKey)
  else if (!(await getGranolaConfig())) throw new GranolaError('errors.granola.not_configured')
  await saveGranolaSettings(patch)
  if (check) await saveGranolaCheck(check)
}

export async function runGranolaCheck(): Promise<GranolaCheck> {
  if (!(await getGranolaConfig())) throw new GranolaError('errors.granola.not_configured')
  const check = await checkGranolaAccess()
  await saveGranolaCheck(check)
  return check
}

// The index and cached transcripts came from this key. Activity links keep
// their snapshot.
export async function removeGranolaConnection(): Promise<void> {
  await clearGranolaConfig()
  await clearGranolaIndex()
  await clearGranolaTranscripts()
}
