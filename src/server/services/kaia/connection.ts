import { and } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { gongTranscriptCache } from '../../../../drizzle/schema.js'
import type { KaiaCheck, KaiaConnectionSummary, KaiaStorage } from '../../../shared/kaia.js'
import { autoLinkGongCalls, type AutoLinkResult } from '../gong/autoLink.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'
import { isTranscriptProviderLive, providerCallScope } from '../transcripts/provider.js'
import { clearKaiaConfig, getKaiaConfig, saveKaiaCheck, saveKaiaSettings } from './config.js'
import { clearKaiaIndex, getKaiaIndexStatus, parseKaiaZipName } from './recordings.js'
import { KaiaError, listKaiaObjects, type KaiaAccess } from './storage.js'

export async function getKaiaConnectionSummary(): Promise<KaiaConnectionSummary> {
  const cfg = await getKaiaConfig()
  const index = await getKaiaIndexStatus()
  return {
    configured: cfg !== null,
    storage: cfg?.storage ?? null,
    secretHint: cfg ? cfg.secret.slice(-4) : null,
    autoLink: cfg?.autoLink ?? true,
    lastCheck: cfg?.lastCheck ?? null,
    indexedRecordings: index.indexedRecordings,
    lastIndexedAt: index.lastIndexedAt,
  }
}

// Lists the first page of the export folder. Reads only. `access` checks
// settings that are not saved yet.
export async function checkKaiaAccess(access?: KaiaAccess, now: Date = new Date()): Promise<KaiaCheck> {
  const page = await listKaiaObjects(access ? { access } : {})
  return { checkedAt: now.toISOString(), ok: true, recordings: page.objects.some((o) => parseKaiaZipName(o.key) !== null) }
}

// A new location or secret is tried against the storage before it is saved;
// one the storage refuses is never stored.
export async function saveKaiaConnection(patch: { storage?: KaiaStorage | undefined; secret?: string | undefined; autoLink?: boolean | undefined }): Promise<void> {
  const cur = await getKaiaConfig()
  let check: KaiaCheck | null = null
  if (patch.storage || patch.secret) {
    const storage = patch.storage ?? cur?.storage
    // The secret on file belongs to the kind of storage it was saved with.
    const secret = patch.secret ?? (cur && storage && cur.storage.kind === storage.kind ? cur.secret : undefined)
    if (!storage || !secret) throw new KaiaError('errors.kaia.not_configured')
    check = await checkKaiaAccess({ storage, secret })
  } else if (!cur) {
    throw new KaiaError('errors.kaia.not_configured')
  }
  await saveKaiaSettings(patch)
  if (check) await saveKaiaCheck(check)
}

export async function runKaiaCheck(): Promise<KaiaCheck> {
  if (!(await getKaiaConfig())) throw new KaiaError('errors.kaia.not_configured')
  const check = await checkKaiaAccess()
  await saveKaiaCheck(check)
  return check
}

export async function clearKaiaTranscripts(): Promise<void> {
  await db.delete(gongTranscriptCache).where(and(providerCallScope('kaia', gongTranscriptCache.gongCallId)))
}

// The index and cached transcripts came from this storage. Activity links
// keep their snapshot.
export async function removeKaiaConnection(): Promise<void> {
  await clearKaiaConfig()
  await clearKaiaIndex()
  await clearKaiaTranscripts()
}

// The same linking pass as every provider's, over Kaia's recordings, when
// Kaia is the active provider and its Link calls automatically switch is on.
export async function runKaiaAutoLink(opts: { source?: 'scheduled' | 'manual' } = {}): Promise<AutoLinkResult | null> {
  const cfg = await getKaiaConfig()
  if (!cfg || !cfg.autoLink || !(await isTranscriptProviderLive('kaia'))) return null
  const startedAt = new Date()
  const source = opts.source ?? 'scheduled'
  try {
    const result = await autoLinkGongCalls({ provider: 'kaia' })
    if (result.linked > 0 || source === 'manual') {
      await writeRun('kaia_auto_link', startedAt, 'ok', `${result.linked} calls linked`, { ...result, source })
    }
    return result
  } catch (err) {
    await writeRun('kaia_auto_link', startedAt, 'error', err instanceof Error ? err.message : String(err), { source })
    throw err
  }
}

let stopFn: (() => void) | null = null
export function startKaiaAutoLinkWorker(): void {
  if (stopFn) return
  stopFn = scheduleJob('kaia_auto_link', 60 * 60 * 1000, async () => {
    await runKaiaAutoLink().catch(() => {})
  }, { firstRunDelayMs: 12 * 60 * 1000 })
}
