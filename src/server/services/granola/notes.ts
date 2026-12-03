import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { gongCalls, systemSettings } from '../../../../drizzle/schema.js'
import { GONG_INDEX_LOOKBACK_DAYS, type GongParty } from '../../../shared/gong.js'
import { GRANOLA_NOTE_ID_RX, granolaCallId } from '../../../shared/transcriptProvider.js'
import { planIndexWindows } from '../gong/calls.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'
import { isTranscriptProviderLive, providerCallScope } from '../transcripts/provider.js'
import { GranolaError, granolaRequest } from './client.js'

// The Granola note index. granola_note_index reads the notes the key can see
// (GET /v1/notes, then GET /v1/notes/{id} for the meeting time and the
// attendees) into gong_calls, the call index every provider shares, as calls
// with a "granola-" id. Suggestions, search and auto-linking then run against
// Postgres, and opening the Transcripts tab costs no Granola request.
// Transcript text is never stored here.

const STATE_KEY = 'granola_note_index_state'
const DAY_MS = 24 * 60 * 60 * 1000
const PAGE_SIZE = 30
// One window reads at most this many pages (30 notes each), so one pass
// can't spend minutes of the key's allowance.
const MAX_PAGES_PER_WINDOW = 20

export interface GranolaCallRow {
  id: string
  title: string | null
  url: string | null
  scheduledAt: Date | null
  startedAt: Date
  durationS: number | null
  calendarEventId: string | null
  // The note owner's email: the person who recorded.
  primaryUserId: string | null
  parties: GongParty[]
  partyEmails: string[]
}

function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

function date(v: unknown): Date | null {
  const s = str(v)
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

function httpsUrl(v: unknown): string | null {
  const s = str(v)
  if (!s) return null
  try { return new URL(s).protocol === 'https:' ? s : null } catch { return null }
}

// One note from GET /v1/notes/{id} as an index row. Null without a usable id
// or any time to place it at. The meeting's scheduled start is its time when
// the note came from a calendar event; otherwise the time the note was made.
export function toGranolaCallRow(raw: unknown): GranolaCallRow | null {
  const n = rec(raw)
  if (!n) return null
  const noteId = str(n['id'])
  if (!noteId || !GRANOLA_NOTE_ID_RX.test(noteId)) return null
  const event = rec(n['calendar_event'])
  const scheduledAt = date(event?.['scheduled_start_time'])
  const scheduledEnd = date(event?.['scheduled_end_time'])
  const startedAt = scheduledAt ?? date(n['created_at'])
  if (!startedAt) return null

  const parties: GongParty[] = []
  const seen = new Set<string>()
  const add = (name: string | null, email: string | null) => {
    const key = email ?? (name ? `name:${name.toLowerCase()}` : null)
    if (!key || seen.has(key)) return
    seen.add(key)
    parties.push({ name, email, title: null, affiliation: 'unknown', speakerId: null, gongUserId: null })
  }
  const owner = rec(n['owner'])
  const ownerEmail = str(owner?.['email'])?.toLowerCase() ?? null
  if (owner) add(str(owner['name']), ownerEmail)
  for (const a of Array.isArray(n['attendees']) ? n['attendees'] : []) {
    const r = rec(a)
    if (r) add(str(r['name']), str(r['email'])?.toLowerCase() ?? null)
  }
  for (const i of Array.isArray(event?.['invitees']) ? event['invitees'] as unknown[] : []) {
    const r = rec(i)
    if (r) add(null, str(r['email'])?.toLowerCase() ?? null)
  }

  const durationMs = scheduledAt && scheduledEnd ? scheduledEnd.getTime() - scheduledAt.getTime() : NaN
  return {
    id: granolaCallId(noteId),
    title: str(n['title']) ?? str(event?.['event_title']),
    url: httpsUrl(n['web_url']),
    scheduledAt,
    startedAt,
    durationS: Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs / 1000) : null,
    calendarEventId: str(event?.['calendar_event_id']),
    primaryUserId: ownerEmail,
    parties,
    partyEmails: [...new Set(parties.map((p) => p.email).filter((e): e is string => !!e))],
  }
}

export interface GranolaNoteRef {
  noteId: string
  updatedAt: Date | null
  deleted: boolean
}

// The notes of one page of GET /v1/notes, and where the next page starts.
export function pickGranolaNotePage(body: unknown): { notes: GranolaNoteRef[]; cursor: string | null } {
  const b = rec(body)
  const list = b && Array.isArray(b['notes']) ? b['notes'] : []
  const notes: GranolaNoteRef[] = []
  for (const raw of list) {
    const n = rec(raw)
    const noteId = n ? str(n['id']) : null
    if (!n || !noteId || !GRANOLA_NOTE_ID_RX.test(noteId)) continue
    notes.push({ noteId, updatedAt: date(n['updated_at']), deleted: date(n['deleted_at']) !== null })
  }
  const cursor = b && b['hasMore'] === true ? str(b['cursor']) : null
  return { notes, cursor }
}

interface IndexState {
  indexedTo: string | null
  backfilledFrom: string | null
  backfillDone: boolean
  lastRunAt: string | null
}

async function loadState(): Promise<IndexState> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, STATE_KEY)).limit(1)
  const v = (row?.value ?? {}) as Record<string, unknown>
  return {
    indexedTo: typeof v['indexedTo'] === 'string' ? v['indexedTo'] : null,
    backfilledFrom: typeof v['backfilledFrom'] === 'string' ? v['backfilledFrom'] : null,
    backfillDone: v['backfillDone'] === true,
    lastRunAt: typeof v['lastRunAt'] === 'string' ? v['lastRunAt'] : null,
  }
}

async function saveState(state: IndexState): Promise<void> {
  await db.insert(systemSettings).values({ key: STATE_KEY, value: state })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: state, updatedAt: new Date() } })
}

export async function getGranolaIndexStatus(): Promise<{ indexedNotes: number; lastIndexedAt: string | null }> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(gongCalls).where(providerCallScope('granola', gongCalls.id))
  return { indexedNotes: Number(row?.n ?? 0), lastIndexedAt: (await loadState()).lastRunAt }
}

// On disconnect. Activity links keep their own snapshot.
export async function clearGranolaIndex(): Promise<void> {
  await db.delete(gongCalls).where(providerCallScope('granola', gongCalls.id))
  await db.delete(systemSettings).where(eq(systemSettings.key, STATE_KEY))
}

async function upsertRows(rows: GranolaCallRow[]): Promise<void> {
  const now = new Date()
  for (const r of rows) {
    const values = {
      id: r.id,
      workspaceId: null,
      title: r.title,
      url: r.url,
      scheduledAt: r.scheduledAt,
      startedAt: r.startedAt,
      durationS: r.durationS,
      scope: null,
      isPrivate: false,
      calendarEventId: r.calendarEventId,
      primaryUserId: r.primaryUserId,
      parties: r.parties,
      partyEmails: r.partyEmails,
      partyUserIds: [] as string[],
      crmObjects: [],
      crmObjectIds: [] as string[],
      indexedAt: now,
    }
    const { id: _id, ...set } = values
    await db.insert(gongCalls).values(values).onConflictDoUpdate({ target: gongCalls.id, set })
  }
}

// Lists one window and reads each note that is new or changed since it was
// last indexed. A note Granola hasn't summarized yet answers 404 and is
// picked up by a later pass, once its summary changes updated_at.
async function readWindow(query: Record<string, string>): Promise<{ read: number; removed: number }> {
  let cursor: string | null = null
  let read = 0
  let removed = 0
  for (let page = 0; page < MAX_PAGES_PER_WINDOW; page++) {
    const res = await granolaRequest('/v1/notes', { query: { ...query, page_size: String(PAGE_SIZE), cursor: cursor ?? undefined } })
    const { notes, cursor: next } = pickGranolaNotePage(res.body)
    const gone = notes.filter((n) => n.deleted).map((n) => granolaCallId(n.noteId))
    if (gone.length > 0) removed += (await db.delete(gongCalls).where(inArray(gongCalls.id, gone)).returning({ id: gongCalls.id })).length
    const live = notes.filter((n) => !n.deleted)
    const known = live.length === 0 ? [] : await db.select({ id: gongCalls.id, indexedAt: gongCalls.indexedAt }).from(gongCalls)
      .where(inArray(gongCalls.id, live.map((n) => granolaCallId(n.noteId))))
    const indexedAt = new Map(known.map((k) => [k.id, k.indexedAt.getTime()]))
    const rows: GranolaCallRow[] = []
    for (const n of live) {
      const at = indexedAt.get(granolaCallId(n.noteId))
      if (at !== undefined && n.updatedAt && n.updatedAt.getTime() <= at) continue
      const one = await granolaRequest(`/v1/notes/${n.noteId}`, { allowStatuses: [404] })
      if (one.status === 404) continue
      const row = toGranolaCallRow(one.body)
      if (row) rows.push(row)
    }
    await upsertRows(rows)
    read += rows.length
    if (!next) break
    cursor = next
  }
  return { read, removed }
}

export interface GranolaIndexResult {
  notes: number
  removed: number
  backfillDone: boolean
}

// One pass: everything changed since the last pass, plus one older 30-day
// slice while the first backfill walks back through the lookback window
// (the same plan as the Gong index).
export async function indexGranolaNotes(now: number = Date.now()): Promise<GranolaIndexResult> {
  const state = await loadState()
  const next: IndexState = { ...state, lastRunAt: new Date(now).toISOString() }
  const floor = now - GONG_INDEX_LOOKBACK_DAYS * DAY_MS
  let notes = 0
  let removed = 0
  for (const w of planIndexWindows(state, now)) {
    const from = new Date(w.from).toISOString()
    const result = w.kind === 'recent'
      ? await readWindow({ updated_after: from })
      : await readWindow({ created_after: from, created_before: new Date(w.to).toISOString() })
    notes += result.read
    removed += result.removed
    if (w.kind === 'recent') {
      next.indexedTo = new Date(w.to).toISOString()
      if (!next.backfilledFrom) next.backfilledFrom = from
    } else {
      next.backfilledFrom = from
    }
  }
  if (next.backfilledFrom && Date.parse(next.backfilledFrom) <= floor) next.backfillDone = true
  removed += (await db.delete(gongCalls).where(and(lt(gongCalls.startedAt, new Date(floor)), providerCallScope('granola', gongCalls.id))).returning({ id: gongCalls.id })).length
  await saveState(next)
  return { notes, removed, backfillDone: next.backfillDone }
}

export async function runGranolaNoteIndex(opts: { source?: 'scheduled' | 'manual' } = {}): Promise<GranolaIndexResult | null> {
  if (!(await isTranscriptProviderLive('granola'))) return null
  const startedAt = new Date()
  try {
    const result = await indexGranolaNotes()
    // A quiet pass records no run row, the same rule as the other pollers.
    if (result.notes > 0 || result.removed > 0 || opts.source === 'manual') {
      await writeRun('granola_note_index', startedAt, 'ok', `${result.notes} notes read`, { ...result, source: opts.source ?? 'scheduled' })
    }
    return result
  } catch (err) {
    const code = err instanceof GranolaError ? err.code : err instanceof Error ? err.message : String(err)
    await writeRun('granola_note_index', startedAt, 'error', code, { source: opts.source ?? 'scheduled' })
    throw err
  }
}

let stopFn: (() => void) | null = null
export function startGranolaNoteIndexWorker(): void {
  if (stopFn) return
  stopFn = scheduleJob('granola_note_index', 15 * 60 * 1000, async () => {
    await runGranolaNoteIndex().catch(() => {})
  }, { firstRunDelayMs: 6 * 60 * 1000 })
}
