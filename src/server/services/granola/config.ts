import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { systemSettings } from '../../../../drizzle/schema.js'
import { decryptToken, encryptToken } from '../config/crypto.js'
import type { GranolaCheck } from '../../../shared/granola.js'

// The install's one Granola connection, in system_settings. The API key is
// AES-256-GCM encrypted with the same cipher as the other integration secrets
// and never leaves the server.
const KEY = 'granola_config'

interface StoredConfig {
  apiKeyEncrypted: string | null
  autoLink: boolean
  lastCheck: GranolaCheck | null
}

function parseStored(v: Record<string, unknown> | undefined): StoredConfig | null {
  if (!v) return null
  const check = v['lastCheck'] && typeof v['lastCheck'] === 'object' ? v['lastCheck'] as Record<string, unknown> : null
  return {
    apiKeyEncrypted: typeof v['apiKeyEncrypted'] === 'string' && v['apiKeyEncrypted'] !== '' ? v['apiKeyEncrypted'] : null,
    autoLink: v['autoLink'] !== false,
    lastCheck: check && typeof check['checkedAt'] === 'string'
      ? { checkedAt: check['checkedAt'], ok: check['ok'] === true, transcripts: typeof check['transcripts'] === 'boolean' ? check['transcripts'] : null }
      : null,
  }
}

async function loadStored(): Promise<StoredConfig | null> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, KEY)).limit(1)
  return parseStored(row?.value as Record<string, unknown> | undefined)
}

async function writeStored(value: StoredConfig): Promise<void> {
  await db.insert(systemSettings).values({ key: KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } })
}

function decryptOrNull(v: string | null): string | null {
  if (!v) return null
  try { return decryptToken(v) } catch { return null }
}

export interface GranolaConfig {
  apiKey: string
  autoLink: boolean
  lastCheck: GranolaCheck | null
}

// Null unless a key is on file and decrypts (a restore onto an install with
// another TOKEN_ENCRYPTION_KEY can't decrypt it; the admin enters it again).
export async function getGranolaConfig(): Promise<GranolaConfig | null> {
  const s = await loadStored()
  const apiKey = decryptOrNull(s?.apiKeyEncrypted ?? null)
  if (!s || !apiKey) return null
  return { apiKey, autoLink: s.autoLink, lastCheck: s.lastCheck }
}

export async function isGranolaConfigured(): Promise<boolean> {
  return (await getGranolaConfig()) !== null
}

// A new key replaces the one on file and clears the last check, which
// described the old key.
export async function saveGranolaSettings(patch: { apiKey?: string | undefined; autoLink?: boolean | undefined }): Promise<void> {
  const cur = (await loadStored()) ?? { apiKeyEncrypted: null, autoLink: true, lastCheck: null }
  const next: StoredConfig = { ...cur }
  if (patch.apiKey) { next.apiKeyEncrypted = encryptToken(patch.apiKey); next.lastCheck = null }
  if (patch.autoLink !== undefined) next.autoLink = patch.autoLink
  await writeStored(next)
}

export async function saveGranolaCheck(check: GranolaCheck): Promise<void> {
  const cur = await loadStored()
  if (!cur) return
  await writeStored({ ...cur, lastCheck: check })
}

export async function clearGranolaConfig(): Promise<void> {
  await db.delete(systemSettings).where(eq(systemSettings.key, KEY))
}
