import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { systemSettings } from '../../../../drizzle/schema.js'
import { decryptToken, encryptToken } from '../config/crypto.js'
import {
  KAIA_AZURE_ACCOUNT_RX, KAIA_AZURE_CONTAINER_RX, KAIA_PREFIX_MAX, KAIA_S3_ACCESS_KEY_ID_RX, KAIA_S3_BUCKET_RX, KAIA_S3_REGION_RX,
  normalizeKaiaPrefix, type KaiaCheck, type KaiaStorage,
} from '../../../shared/kaia.js'

// The install's one Kaia export location, in system_settings. The secret (the
// S3 secret access key or the Azure SAS token) is AES-256-GCM encrypted with
// the same cipher as the other integration secrets and never leaves the
// server.
const KEY = 'kaia_config'

interface StoredConfig {
  storage: KaiaStorage | null
  secretEncrypted: string | null
  autoLink: boolean
  lastCheck: KaiaCheck | null
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

// The storage settings as saved or as sent by the card. Null when any name
// is not one the storage service itself would accept.
export function parseKaiaStorage(raw: unknown): KaiaStorage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const v = raw as Record<string, unknown>
  const rawPrefix = str(v['prefix'])
  if (rawPrefix.length > KAIA_PREFIX_MAX) return null
  const prefix = normalizeKaiaPrefix(rawPrefix)
  if (v['kind'] === 's3') {
    const bucket = str(v['bucket']).trim()
    const region = str(v['region']).trim()
    const accessKeyId = str(v['accessKeyId']).trim()
    if (!KAIA_S3_BUCKET_RX.test(bucket) || !KAIA_S3_REGION_RX.test(region) || !KAIA_S3_ACCESS_KEY_ID_RX.test(accessKeyId)) return null
    return { kind: 's3', bucket, region, prefix, accessKeyId }
  }
  if (v['kind'] === 'azure_blob') {
    const account = str(v['account']).trim()
    const container = str(v['container']).trim()
    if (!KAIA_AZURE_ACCOUNT_RX.test(account) || !KAIA_AZURE_CONTAINER_RX.test(container)) return null
    return { kind: 'azure_blob', account, container, prefix }
  }
  return null
}

function parseStored(v: Record<string, unknown> | undefined): StoredConfig | null {
  if (!v) return null
  const check = v['lastCheck'] && typeof v['lastCheck'] === 'object' ? v['lastCheck'] as Record<string, unknown> : null
  return {
    storage: parseKaiaStorage(v['storage']),
    secretEncrypted: typeof v['secretEncrypted'] === 'string' && v['secretEncrypted'] !== '' ? v['secretEncrypted'] : null,
    autoLink: v['autoLink'] !== false,
    lastCheck: check && typeof check['checkedAt'] === 'string'
      ? { checkedAt: check['checkedAt'], ok: check['ok'] === true, recordings: check['recordings'] === true }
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

export interface KaiaConfig {
  storage: KaiaStorage
  secret: string
  autoLink: boolean
  lastCheck: KaiaCheck | null
}

// Null unless a storage location and a secret that decrypts are on file (a
// restore onto an install with another TOKEN_ENCRYPTION_KEY can't decrypt
// it; the admin enters it again).
export async function getKaiaConfig(): Promise<KaiaConfig | null> {
  const s = await loadStored()
  const secret = decryptOrNull(s?.secretEncrypted ?? null)
  if (!s || !s.storage || !secret) return null
  return { storage: s.storage, secret, autoLink: s.autoLink, lastCheck: s.lastCheck }
}

export async function isKaiaConfigured(): Promise<boolean> {
  return (await getKaiaConfig()) !== null
}

// A new location or secret clears the last check, which described the old one.
export async function saveKaiaSettings(patch: { storage?: KaiaStorage | undefined; secret?: string | undefined; autoLink?: boolean | undefined }): Promise<void> {
  const cur = (await loadStored()) ?? { storage: null, secretEncrypted: null, autoLink: true, lastCheck: null }
  const next: StoredConfig = { ...cur }
  if (patch.storage) { next.storage = patch.storage; next.lastCheck = null }
  if (patch.secret) { next.secretEncrypted = encryptToken(patch.secret); next.lastCheck = null }
  if (patch.autoLink !== undefined) next.autoLink = patch.autoLink
  await writeStored(next)
}

export async function saveKaiaCheck(check: KaiaCheck): Promise<void> {
  const cur = await loadStored()
  if (!cur) return
  await writeStored({ ...cur, lastCheck: check })
}

export async function clearKaiaConfig(): Promise<void> {
  await db.delete(systemSettings).where(eq(systemSettings.key, KEY))
}
