import { createHash } from 'node:crypto'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { gongCalls, systemSettings } from '../../../../drizzle/schema.js'
import { GONG_INDEX_LOOKBACK_DAYS, type GongParty, type GongTranscriptMonologue } from '../../../shared/gong.js'
import { KAIA_CALL_ID_RX, KAIA_CALL_PREFIX } from '../../../shared/transcriptProvider.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'
import { isTranscriptProviderLive, providerCallScope } from '../transcripts/provider.js'
import { KaiaError, listKaiaObjects, readKaiaRange, type KaiaObject } from './storage.js'
import { ZipFormatError, readZipDirectory, readZipEntry, type RangeReader, type ZipEntry } from './zip.js'

// The Kaia recording index. kaia_export_index lists the export folder, and
// for each zip it has not seen reads the meeting's small JSON file out of it
// (title, times, people) into gong_calls, the call index every provider
// shares, as a call with a "kaia-" id. Suggestions, search and auto-linking
// then run against Postgres. The transcript is read out of the same zip the
// first time someone opens it, and cached like every provider's. The
// recording itself is never downloaded.

const STATE_KEY = 'kaia_export_index_state'
const DAY_MS = 24 * 60 * 60 * 1000
// One pass lists at most this many pages (1,000 objects each) and reads at
// most this many new zips; the rest wait for the next pass.
const MAX_LIST_PAGES = 100
export const KAIA_MAX_NEW_PER_PASS = 100
const MAX_METADATA_BYTES = 2 * 1024 * 1024
const MAX_TRANSCRIPT_BYTES = 8 * 1024 * 1024
// Zips that could not be read are remembered so a broken one is not tried
// again on every pass.
const MAX_SKIPPED = 2000

export function kaiaCallId(objectKey: string): string {
  return `${KAIA_CALL_PREFIX}${createHash('sha256').update(objectKey, 'utf8').digest('hex').slice(0, 32)}`
}

function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

function pick(o: Record<string, unknown>, ...names: string[]): unknown {
  for (const n of names) if (o[n] !== undefined && o[n] !== null) return o[n]
  return undefined
}

// A time as an ISO string, or as seconds or milliseconds since 1970.
function time(v: unknown): Date | null {
  let d: Date | null = null
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) d = new Date(v < 1e12 ? v * 1000 : v)
  else if (typeof v === 'string' && v.trim() !== '') d = new Date(v.trim())
  return d && !Number.isNaN(d.getTime()) ? d : null
}

// What the zip's own name says: "KAIA-<time>+<instance id>.zip".
export function parseKaiaZipName(key: string): { at: Date | null; instanceId: string | null } | null {
  const base = key.slice(key.lastIndexOf('/') + 1)
  if (!/\.zip$/i.test(base)) return null
  const m = /^KAIA-(\d{4}-\d{2}-\d{2}T\d{2}[:_]?\d{2}[:_]?\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\+(.+)\.zip$/i.exec(base)
  if (!m) return { at: null, instanceId: null }
  return { at: time((m[1] ?? '').replace(/_/g, ':')), instanceId: str(m[2]) }
}

export interface KaiaMeeting {
  title: string | null
  instanceId: string | null
  startedAt: Date | null
  durationS: number | null
  people: { name: string | null; email: string | null }[]
}

// The meeting JSON inside an export zip. Field names are read leniently
// (snake_case or camelCase).
export function parseKaiaMeeting(raw: unknown): KaiaMeeting | null {
  const o = rec(raw)
  if (!o) return null
  const startedAt = time(pick(o, 'startTime', 'start_time', 'startedAt', 'started_at'))
  const endedAt = time(pick(o, 'endTime', 'end_time', 'endedAt', 'ended_at'))
  const rawDuration = Number(pick(o, 'durationInSeconds', 'duration_in_seconds', 'duration'))
  const fromTimes = startedAt && endedAt ? (endedAt.getTime() - startedAt.getTime()) / 1000 : NaN
  const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : fromTimes
  const list = pick(o, 'participants', 'attendees')
  const people: KaiaMeeting['people'] = []
  const seen = new Set<string>()
  for (const p of Array.isArray(list) ? list : []) {
    const r = rec(p)
    if (!r) continue
    const name = str(pick(r, 'name', 'displayName', 'display_name'))
    const rawEmail = str(pick(r, 'email', 'emailAddress', 'email_address'))?.toLowerCase() ?? null
    const email = rawEmail && /^[^\s@]+@[^\s@]+$/.test(rawEmail) ? rawEmail : null
    const key = email ?? (name ? `name:${name.toLowerCase()}` : null)
    if (!key || seen.has(key)) continue
    seen.add(key)
    people.push({ name, email })
  }
  return {
    title: str(pick(o, 'title', 'name', 'meetingTitle', 'meeting_title')),
    instanceId: str(pick(o, 'instance_id', 'instanceId')),
    startedAt,
    durationS: Number.isFinite(duration) && duration > 0 && duration < 7 * 24 * 3600 ? Math.round(duration) : null,
    people,
  }
}

export interface KaiaSourceRef {
  key: string
  size: number
}

export function parseKaiaSourceRef(raw: unknown): KaiaSourceRef | null {
  const o = rec(raw)
  const key = o ? str(o['key']) : null
  const size = o ? Number(o['size']) : NaN
  return key && Number.isSafeInteger(size) && size > 0 ? { key, size } : null
}

export interface KaiaCallRow {
  id: string
  title: string | null
  url: string | null
  startedAt: Date
  durationS: number | null
  parties: GongParty[]
  partyEmails: string[]
  sourceRef: KaiaSourceRef
}

const INSTANCE_ID_RX = /^[A-Za-z0-9_-]{1,120}$/

// One export zip as an index row. The meeting's own start time wins, then
// the time in the zip's name, then when the zip was written. Null when none
// of the three is known.
export function toKaiaCallRow(obj: KaiaObject, meeting: KaiaMeeting | null): KaiaCallRow | null {
  const name = parseKaiaZipName(obj.key)
  if (!name) return null
  const startedAt = meeting?.startedAt ?? name.at ?? obj.lastModified
  if (!startedAt) return null
  const instanceId = meeting?.instanceId ?? name.instanceId
  const parties: GongParty[] = (meeting?.people ?? []).map((p) => ({
    name: p.name, email: p.email, title: null, affiliation: 'unknown', speakerId: null, gongUserId: null,
  }))
  return {
    id: kaiaCallId(obj.key),
    title: meeting?.title ?? null,
    // The recording's page, which the person's own sign-in still guards.
    url: instanceId && INSTANCE_ID_RX.test(instanceId) ? `https://web.outreach.io/kaia/record/${instanceId}` : null,
    startedAt,
    durationS: meeting?.durationS ?? null,
    parties,
    partyEmails: [...new Set(parties.map((p) => p.email).filter((e): e is string => !!e))],
    sourceRef: { key: obj.key, size: obj.size },
  }
}

// A file in the zip that is real content, not a folder or an archive
// tool's bookkeeping.
function contentEntry(entries: ZipEntry[], ext: string): ZipEntry | null {
  return entries.find((e) => e.name.toLowerCase().endsWith(ext) && !e.name.endsWith('/') && !e.name.startsWith('__MACOSX/') && !e.name.split('/').pop()!.startsWith('.')) ?? null
}

const HEADER_RX = /^\s*(\d{1,2}):(\d{2}):(\d{2})\s*-\s*(?:\(\d+\)\s*)?(.+?):\s*(.*)$/

// The transcript text file: a line naming the time and the speaker
// ("00:00:06 - (2)Dana Lee:"), then what they said, until the next such line.
export function parseKaiaTranscript(text: string): GongTranscriptMonologue[] {
  const out: GongTranscriptMonologue[] = []
  let current: { start: number; parts: string[]; speaker: string } | null = null
  const flush = () => {
    if (!current) return
    const said = current.parts.join(' ').replace(/\s+/g, ' ').trim()
    if (said !== '') {
      const prev = out[out.length - 1]
      if (prev && prev.speakerId === current.speaker) prev.sentences.push({ start: current.start, text: said })
      else out.push({ speakerId: current.speaker, topic: null, sentences: [{ start: current.start, text: said }] })
    }
    current = null
  }
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const m = HEADER_RX.exec(line)
    if (m) {
      flush()
      const start = (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000
      current = { start, parts: m[5] ? [m[5]] : [], speaker: (m[4] ?? '').trim() }
    } else if (current && line.trim() !== '') {
      current.parts.push(line.trim())
    }
  }
  flush()
  return out
}

function readerFor(key: string): RangeReader {
  return (start, end) => readKaiaRange(key, start, end)
}

// Null when the zip is gone, is not a readable zip, or holds no transcript.
export async function fetchKaiaTranscript(callId: string): Promise<GongTranscriptMonologue[] | null> {
  if (!KAIA_CALL_ID_RX.test(callId)) return null
  const [row] = await db.select({ sourceRef: gongCalls.sourceRef }).from(gongCalls).where(eq(gongCalls.id, callId)).limit(1)
  const ref = parseKaiaSourceRef(row?.sourceRef)
  if (!ref) return null
  const read = readerFor(ref.key)
  try {
    const entry = contentEntry(await readZipDirectory(read, ref.size), '.txt')
    if (!entry) return null
    const monologues = parseKaiaTranscript((await readZipEntry(read, entry, MAX_TRANSCRIPT_BYTES)).toString('utf8'))
    return monologues.length > 0 ? monologues : null
  } catch (err) {
    if (err instanceof ZipFormatError) return null
    if (err instanceof KaiaError && (err.code === 'errors.kaia.not_found' || err.code === 'errors.kaia.bad_response')) return null
    throw err
  }
}

interface IndexState {
  lastRunAt: string | null
  skipped: string[]
}

async function loadState(): Promise<IndexState> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, STATE_KEY)).limit(1)
  const v = (row?.value ?? {}) as Record<string, unknown>
  return {
    lastRunAt: typeof v['lastRunAt'] === 'string' ? v['lastRunAt'] : null,
    skipped: Array.isArray(v['skipped']) ? v['skipped'].filter((s): s is string => typeof s === 'string') : [],
  }
}

async function saveState(state: IndexState): Promise<void> {
  await db.insert(systemSettings).values({ key: STATE_KEY, value: state })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: state, updatedAt: new Date() } })
}

export async function getKaiaIndexStatus(): Promise<{ indexedRecordings: number; lastIndexedAt: string | null }> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(gongCalls).where(providerCallScope('kaia', gongCalls.id))
  return { indexedRecordings: Number(row?.n ?? 0), lastIndexedAt: (await loadState()).lastRunAt }
}

// On disconnect. Activity links keep their own snapshot.
export async function clearKaiaIndex(): Promise<void> {
  await db.delete(gongCalls).where(providerCallScope('kaia', gongCalls.id))
  await db.delete(systemSettings).where(eq(systemSettings.key, STATE_KEY))
}

async function upsertRows(rows: KaiaCallRow[]): Promise<void> {
  const now = new Date()
  for (const r of rows) {
    const values = {
      id: r.id,
      workspaceId: null,
      title: r.title,
      url: r.url,
      scheduledAt: null,
      startedAt: r.startedAt,
      durationS: r.durationS,
      scope: null,
      isPrivate: false,
      calendarEventId: null,
      primaryUserId: null,
      parties: r.parties,
      partyEmails: r.partyEmails,
      partyUserIds: [] as string[],
      crmObjects: [],
      crmObjectIds: [] as string[],
      sourceRef: r.sourceRef,
      indexedAt: now,
    }
    const { id: _id, ...set } = values
    await db.insert(gongCalls).values(values).onConflictDoUpdate({ target: gongCalls.id, set })
  }
}

async function knownIds(ids: string[]): Promise<Set<string>> {
  const known = new Set<string>()
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500)
    for (const r of await db.select({ id: gongCalls.id }).from(gongCalls).where(inArray(gongCalls.id, part))) known.add(r.id)
  }
  return known
}

export interface KaiaIndexResult {
  // Zips in the export folder from the lookback window.
  listed: number
  recordings: number
  skipped: number
  removed: number
  // More new zips than one pass reads: the next pass continues.
  more: boolean
}

export async function indexKaiaExport(now: number = Date.now()): Promise<KaiaIndexResult> {
  const state = await loadState()
  const floor = now - GONG_INDEX_LOOKBACK_DAYS * DAY_MS
  const zips: KaiaObject[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const res = await listKaiaObjects({ cursor })
    for (const o of res.objects) {
      if (!parseKaiaZipName(o.key) || o.size < 22) continue
      if (o.lastModified && o.lastModified.getTime() < floor) continue
      zips.push(o)
    }
    if (!res.cursor) break
    cursor = res.cursor
  }

  const idOf = new Map(zips.map((z) => [z.key, kaiaCallId(z.key)]))
  const known = await knownIds([...idOf.values()])
  const skippedBefore = new Set(state.skipped)
  const fresh = zips
    .filter((z) => { const id = idOf.get(z.key)!; return !known.has(id) && !skippedBefore.has(id) })
    .sort((a, b) => (b.lastModified?.getTime() ?? 0) - (a.lastModified?.getTime() ?? 0))
  const todo = fresh.slice(0, KAIA_MAX_NEW_PER_PASS)

  const rows: KaiaCallRow[] = []
  const skipped: string[] = []
  for (const obj of todo) {
    const read = readerFor(obj.key)
    try {
      const entries = await readZipDirectory(read, obj.size)
      const meta = contentEntry(entries, '.json')
      let meeting = null
      if (meta) {
        try { meeting = parseKaiaMeeting(JSON.parse((await readZipEntry(read, meta, MAX_METADATA_BYTES)).toString('utf8').replace(/^﻿/, ''))) } catch (err) {
          if (!(err instanceof SyntaxError) && !(err instanceof ZipFormatError)) throw err
        }
      }
      const row = toKaiaCallRow(obj, meeting)
      // Older than the lookback window by its own meeting time.
      if (!row || row.startedAt.getTime() < floor) { skipped.push(idOf.get(obj.key)!); continue }
      rows.push(row)
    } catch (err) {
      if (err instanceof ZipFormatError) { skipped.push(idOf.get(obj.key)!); continue }
      // Removed, or rewritten, between the listing and the read: next pass.
      if (err instanceof KaiaError && (err.code === 'errors.kaia.not_found' || err.code === 'errors.kaia.bad_response')) continue
      throw err
    }
  }
  await upsertRows(rows)
  const removed = (await db.delete(gongCalls).where(and(lt(gongCalls.startedAt, new Date(floor)), providerCallScope('kaia', gongCalls.id))).returning({ id: gongCalls.id })).length
  // Only zips still in the folder stay on the skipped list.
  const stillThere = new Set(idOf.values())
  const nextSkipped = [...new Set([...state.skipped.filter((id) => stillThere.has(id)), ...skipped])].slice(-MAX_SKIPPED)
  await saveState({ lastRunAt: new Date(now).toISOString(), skipped: nextSkipped })
  return { listed: zips.length, recordings: rows.length, skipped: skipped.length, removed, more: fresh.length > todo.length }
}

export async function runKaiaExportIndex(opts: { source?: 'scheduled' | 'manual' } = {}): Promise<KaiaIndexResult | null> {
  if (!(await isTranscriptProviderLive('kaia'))) return null
  const startedAt = new Date()
  try {
    const result = await indexKaiaExport()
    // A quiet pass records no run row, the same rule as the other pollers.
    if (result.recordings > 0 || result.removed > 0 || opts.source === 'manual') {
      await writeRun('kaia_export_index', startedAt, 'ok', `${result.recordings} recordings read`, { ...result, source: opts.source ?? 'scheduled' })
    }
    return result
  } catch (err) {
    const code = err instanceof KaiaError ? err.code : err instanceof Error ? err.message : String(err)
    await writeRun('kaia_export_index', startedAt, 'error', code, { source: opts.source ?? 'scheduled' })
    throw err
  }
}

let stopFn: (() => void) | null = null
export function startKaiaExportIndexWorker(): void {
  if (stopFn) return
  // The export is written once a day; an hourly look finds it soon after.
  stopFn = scheduleJob('kaia_export_index', 60 * 60 * 1000, async () => {
    await runKaiaExportIndex().catch(() => {})
  }, { firstRunDelayMs: 7 * 60 * 1000 })
}
