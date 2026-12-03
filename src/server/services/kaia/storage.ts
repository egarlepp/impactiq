import { createHash, createHmac } from 'node:crypto'
import type { KaiaStorage } from '../../../shared/kaia.js'
import { recordIntegrationCall } from '../health/integrationStatus.js'
import { safeFetch } from '../net/safeFetch.js'
import { getKaiaConfig } from './config.js'

// Reads the storage Kaia's Daily Export writes to: an AWS S3 bucket or an
// Azure Blob Storage container. Two operations only, both reads: list the
// objects in the export folder, and read a byte range of one of them. Every
// request goes through kaiaStorageFetch(), to a host built from names that
// were checked against the service's own naming rules (shared/kaia.ts), so
// nothing an admin types can point the server anywhere else. Failures throw
// KaiaError with an i18n key, never the storage's own response text.

export type KaiaErrorCode =
  | 'errors.kaia.not_configured'
  | 'errors.kaia.unauthorized'
  | 'errors.kaia.not_found'
  | 'errors.kaia.unreachable'
  | 'errors.kaia.bad_response'

export class KaiaError extends Error {
  constructor(public readonly code: KaiaErrorCode, public readonly status?: number) {
    super(code)
    this.name = 'KaiaError'
  }
}

export interface KaiaAccess {
  storage: KaiaStorage
  secret: string
}

export interface KaiaObject {
  key: string
  size: number
  lastModified: Date | null
}

const TIMEOUT_MS = 30_000
// The most one ranged read may ask for. A transcript of several hours is a
// few hundred kilobytes; nothing ImpactIQ reads from a zip comes near this.
export const KAIA_MAX_RANGE_BYTES = 24 * 1024 * 1024
const LIST_PAGE = 1000

export function kaiaStorageHost(storage: KaiaStorage): string {
  return storage.kind === 's3'
    ? `${storage.bucket}.s3.${storage.region}.amazonaws.com`
    : `${storage.account}.blob.core.windows.net`
}

// RFC 3986 encoding, the form AWS signs: everything but the unreserved
// characters is percent-encoded.
function rfc3986(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

function encodePath(key: string): string {
  return key.split('/').map(rfc3986).join('/')
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest()
}

const EMPTY_SHA256 = createHash('sha256').update('').digest('hex')

// AWS Signature Version 4 for a GET with no body. Returns the headers to send.
export function signS3Get(input: {
  host: string
  region: string
  path: string
  query: Record<string, string>
  accessKeyId: string
  secretAccessKey: string
  now: Date
}): { headers: Record<string, string>; canonicalQuery: string } {
  const amzDate = input.now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const canonicalQuery = Object.keys(input.query).sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(input.query[k] ?? '')}`).join('&')
  const canonicalHeaders = `host:${input.host}\nx-amz-content-sha256:${EMPTY_SHA256}\nx-amz-date:${amzDate}\n`
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date'
  const canonicalRequest = ['GET', input.path, canonicalQuery, canonicalHeaders, signedHeaders, EMPTY_SHA256].join('\n')
  const scope = `${day}/${input.region}/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonicalRequest, 'utf8').digest('hex')].join('\n')
  const kDate = hmac(`AWS4${input.secretAccessKey}`, day)
  const kSigning = hmac(hmac(hmac(kDate, input.region), 's3'), 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(toSign, 'utf8').digest('hex')
  return {
    canonicalQuery,
    headers: {
      'x-amz-date': amzDate,
      'x-amz-content-sha256': EMPTY_SHA256,
      Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  }
}

// An Azure SAS token is a query string. Only its own parameters are passed
// on, each encoded again, so a pasted token can't add a path or a host.
function sasParams(token: string): [string, string][] {
  const raw = token.trim().replace(/^\?/, '')
  return [...new URLSearchParams(raw)].filter(([k]) => /^[a-z]{1,12}$/i.test(k))
}

interface Request {
  // The object's key, or '' for a listing.
  key: string
  query: Record<string, string>
  range?: { start: number; end: number }
}

async function kaiaStorageFetch(access: KaiaAccess, req: Request, now: Date = new Date()): Promise<Response> {
  const { storage, secret } = access
  const host = kaiaStorageHost(storage)
  const headers: Record<string, string> = {}
  let url: string
  if (storage.kind === 's3') {
    const path = `/${encodePath(req.key)}`
    const signed = signS3Get({ host, region: storage.region, path, query: req.query, accessKeyId: storage.accessKeyId, secretAccessKey: secret, now })
    Object.assign(headers, signed.headers)
    url = `https://${host}${path}${signed.canonicalQuery ? `?${signed.canonicalQuery}` : ''}`
  } else {
    const params = new URLSearchParams(req.query)
    for (const [k, v] of sasParams(secret)) params.set(k, v)
    const path = req.key === '' ? `/${storage.container}` : `/${storage.container}/${encodePath(req.key)}`
    headers['x-ms-version'] = '2021-08-06'
    url = `https://${host}${path}?${params.toString()}`
  }
  if (req.range) headers['Range'] = `bytes=${req.range.start}-${req.range.end}`

  let res: Response
  try {
    res = await safeFetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    recordIntegrationCall('kaia', false, 'errors.kaia.unreachable')
    throw new KaiaError('errors.kaia.unreachable')
  }
  if (res.status === 401 || res.status === 403) {
    recordIntegrationCall('kaia', false, 'errors.kaia.unauthorized')
    throw new KaiaError('errors.kaia.unauthorized', res.status)
  }
  if (res.status === 404) {
    // The storage answered; the bucket, container or object is not there.
    recordIntegrationCall('kaia', true)
    throw new KaiaError('errors.kaia.not_found', 404)
  }
  if (!res.ok) {
    // Includes a 3xx: a bucket in another region answers with a redirect,
    // which is never followed.
    recordIntegrationCall('kaia', false, `Kaia export storage answered ${res.status}`)
    throw new KaiaError(res.status >= 500 ? 'errors.kaia.unreachable' : 'errors.kaia.bad_response', res.status)
  }
  recordIntegrationCall('kaia', true)
  return res
}

function decodeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
}

function tag(block: string, name: string): string | null {
  const open = block.indexOf(`<${name}>`)
  if (open < 0) return null
  const close = block.indexOf(`</${name}>`, open)
  if (close < 0) return null
  return decodeXml(block.slice(open + name.length + 2, close))
}

function blocks(xml: string, name: string): string[] {
  const out: string[] = []
  let at = 0
  for (;;) {
    const open = xml.indexOf(`<${name}>`, at)
    if (open < 0) break
    const close = xml.indexOf(`</${name}>`, open)
    if (close < 0) break
    out.push(xml.slice(open + name.length + 2, close))
    at = close + name.length + 3
  }
  return out
}

function toObject(key: string | null, size: string | null, modified: string | null): KaiaObject | null {
  const n = Number(size)
  if (!key || !Number.isSafeInteger(n) || n < 0) return null
  const d = modified ? new Date(modified) : null
  return { key, size: n, lastModified: d && !Number.isNaN(d.getTime()) ? d : null }
}

// One page of S3's ListObjectsV2 answer.
export function parseS3Listing(xml: string): { objects: KaiaObject[]; cursor: string | null } {
  const objects = blocks(xml, 'Contents')
    .map((b) => toObject(tag(b, 'Key'), tag(b, 'Size'), tag(b, 'LastModified')))
    .filter((o): o is KaiaObject => o !== null)
  const cursor = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'NextContinuationToken') : null
  return { objects, cursor }
}

// One page of Azure's List Blobs answer.
export function parseAzureListing(xml: string): { objects: KaiaObject[]; cursor: string | null } {
  const objects = blocks(xml, 'Blob')
    .map((b) => toObject(tag(b, 'Name'), tag(b, 'Content-Length'), tag(b, 'Last-Modified')))
    .filter((o): o is KaiaObject => o !== null)
  const marker = tag(xml, 'NextMarker')
  return { objects, cursor: marker && marker !== '' ? marker : null }
}

async function accessOrThrow(access?: KaiaAccess): Promise<KaiaAccess> {
  if (access) return access
  const cfg = await getKaiaConfig()
  if (!cfg) throw new KaiaError('errors.kaia.not_configured')
  return { storage: cfg.storage, secret: cfg.secret }
}

// One page of the export folder. `access` lists with settings that are not
// saved yet (the check before saving).
export async function listKaiaObjects(opts: { cursor?: string | null; pageSize?: number; access?: KaiaAccess } = {}): Promise<{ objects: KaiaObject[]; cursor: string | null }> {
  const access = await accessOrThrow(opts.access)
  const size = String(Math.min(Math.max(opts.pageSize ?? LIST_PAGE, 1), LIST_PAGE))
  const { storage } = access
  if (storage.kind === 's3') {
    const query: Record<string, string> = { 'list-type': '2', 'max-keys': size }
    if (storage.prefix) query['prefix'] = storage.prefix
    if (opts.cursor) query['continuation-token'] = opts.cursor
    const res = await kaiaStorageFetch(access, { key: '', query })
    return parseS3Listing(await res.text())
  }
  const query: Record<string, string> = { restype: 'container', comp: 'list', maxresults: size }
  if (storage.prefix) query['prefix'] = storage.prefix
  if (opts.cursor) query['marker'] = opts.cursor
  const res = await kaiaStorageFetch(access, { key: '', query })
  return parseAzureListing(await res.text())
}

// Bytes start..end (inclusive) of one object.
export async function readKaiaRange(key: string, start: number, end: number, access?: KaiaAccess): Promise<Buffer> {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end - start + 1 > KAIA_MAX_RANGE_BYTES) {
    throw new KaiaError('errors.kaia.bad_response')
  }
  const res = await kaiaStorageFetch(await accessOrThrow(access), { key, query: {}, range: { start, end } })
  // 200 would be the whole object, recording included: never read that.
  if (res.status !== 206) {
    await res.body?.cancel().catch(() => {})
    throw new KaiaError('errors.kaia.bad_response', res.status)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length !== end - start + 1) throw new KaiaError('errors.kaia.bad_response')
  return buf
}
