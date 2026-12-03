// Kaia connection (Call Transcripts, v1.521.0): types shared by the server
// and Admin → Integrations → Call Transcripts → Kaia.
//
// Kaia has no API to read a recording with. What it has is the Daily Export:
// once a day it writes one zip per recording into storage the customer owns.
// Each zip holds the transcript as text, the recording itself, and a small
// JSON file about the meeting (title, times, who was on it). ImpactIQ reads
// those zips where they already are. It never talks to Kaia.
//
// Two kinds of storage are read: an AWS S3 bucket and an Azure Blob Storage
// container. (The export can also go to an SFTP server; ImpactIQ does not
// read that.) Both are read with ranged requests, so only the meeting's JSON
// and its transcript are ever downloaded, never the recording.
//
// A recording is indexed as a call (id "kaia-" plus a hash of the zip's path)
// in the same index every provider's calls use.

export const KAIA_STORAGE_KINDS = ['s3', 'azure_blob'] as const
export type KaiaStorageKind = (typeof KAIA_STORAGE_KINDS)[number]

export function isKaiaStorageKind(v: unknown): v is KaiaStorageKind {
  return typeof v === 'string' && (KAIA_STORAGE_KINDS as readonly string[]).includes(v)
}

// The names below become part of a host name, so they are held to what the
// two services themselves allow. A bucket with a dot in its name is refused:
// its host name would not match the service's certificate.
export const KAIA_S3_BUCKET_RX = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/
export const KAIA_S3_REGION_RX = /^[a-z]{2}(-[a-z]+){1,3}-\d$/
export const KAIA_S3_ACCESS_KEY_ID_RX = /^[A-Z0-9]{16,128}$/
export const KAIA_AZURE_ACCOUNT_RX = /^[a-z0-9]{3,24}$/
export const KAIA_AZURE_CONTAINER_RX = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){1,61}[a-z0-9]$/
export const KAIA_PREFIX_MAX = 300
export const KAIA_SECRET_MIN = 16
export const KAIA_SECRET_MAX = 2000

export interface KaiaS3Storage {
  kind: 's3'
  bucket: string
  region: string
  // The folder the export writes to, "" for the top of the bucket.
  prefix: string
  accessKeyId: string
}

export interface KaiaAzureStorage {
  kind: 'azure_blob'
  account: string
  container: string
  prefix: string
}

export type KaiaStorage = KaiaS3Storage | KaiaAzureStorage

// A folder path as the storage services expect it: no leading slash, one
// trailing slash unless empty.
export function normalizeKaiaPrefix(raw: string): string {
  const parts = raw.trim().split('/').map((p) => p.trim()).filter((p) => p !== '')
  return parts.length === 0 ? '' : `${parts.join('/')}/`
}

export interface KaiaCheck {
  checkedAt: string
  // The storage answered a listing of the folder.
  ok: boolean
  // Whether that listing held at least one export zip.
  recordings: boolean
}

export interface KaiaConnectionSummary {
  configured: boolean
  storage: KaiaStorage | null
  // Last 4 characters of the secret on file (the S3 secret access key or the
  // Azure SAS token).
  secretHint: string | null
  autoLink: boolean
  lastCheck: KaiaCheck | null
  // Recordings in ImpactIQ's index, and when the index last read the storage.
  indexedRecordings: number
  lastIndexedAt: string | null
}
