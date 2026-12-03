import crypto from 'crypto'
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  activities, activityGongCalls, gongCalls, gongLinkDismissals, outlookEvents, systemSettings, userIntegrations, users,
} from '../../../../drizzle/schema.js'
import { GONG_INDEX_LOOKBACK_DAYS, type GongParty, type GongTranscriptMonologue } from '../../../shared/gong.js'
import { TEAMS_CALL_PREFIX } from '../../../shared/transcriptProvider.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'
import { isTranscriptProviderLive, providerCallScope } from '../transcripts/provider.js'
import { TeamsError, teamsAccessOf, teamsAccessToken, teamsGraphGet } from './client.js'
import { getTeamsTranscriptsConfig } from './config.js'

// Microsoft Teams transcripts (Call Transcripts, v1.519.0).
//
// Teams has no list of "every recorded meeting" a delegated token can read,
// so the index is built from the calendar ImpactIQ already caches: for a
// Teams meeting that has ended, ask Graph, as the person whose calendar it is
// on, for that meeting's transcripts, and keep each one in gong_calls (the
// call index every provider shares) as a call with a "teams-" id. The Graph
// ids and who can read the transcript stay in source_ref. Transcript text is
// only fetched when someone opens it.
//
// A meeting marked Private or Confidential is never looked up.

const STATE_KEY = 'teams_transcript_index_state'
const MIN_MS = 60 * 1000
const HOUR_MS = 60 * MIN_MS
const DAY_MS = 24 * HOUR_MS
// A meeting is looked at once it has been over for this long...
const SETTLE_MS = 10 * MIN_MS
// ...again every two hours for two days, since Teams can take a while to
// publish a transcript, and never once it is this old.
const RECHECK_EVERY_MS = 2 * HOUR_MS
const LOOKBACK_MS = 14 * DAY_MS
// One pass looks up at most this many meetings (two Graph requests each).
const MAX_EVENTS_PER_PASS = 60
// A transcript belongs to this occurrence of a recurring meeting when it
// started within this margin of the occurrence.
const OCCURRENCE_MARGIN_MS = 30 * MIN_MS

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

export function teamsCallId(meetingId: string, transcriptId: string): string {
  return TEAMS_CALL_PREFIX + crypto.createHash('sha256').update(`${meetingId}\n${transcriptId}`).digest('hex').slice(0, 32)
}

// ── WebVTT ────────────────────────────────────────────────────────────────

function vttMs(t: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(t.trim())
  if (!m) return null
  return ((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number((m[4] ?? '0').padEnd(3, '0'))
}

// Cue markup out, repeated until nothing is left to remove. Then the entities,
// "&amp;" last. The result is shown as text, never as HTML.
function stripTags(s: string): string {
  let out = s
  let prev: string
  do {
    prev = out
    out = out.replace(/<[^>]*>/g, '')
  } while (out !== prev)
  return out
}

function plain(s: string): string {
  return stripTags(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&(?:apos|#39);/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
}

// A Teams transcript (WebVTT, each cue "<v Speaker Name>text</v>") in the
// shape the Transcripts tab reads: runs of lines by one speaker, each line's
// offset in milliseconds. The speaker id is the speaker's name.
export function parseTeamsVtt(vtt: string): GongTranscriptMonologue[] {
  const out: GongTranscriptMonologue[] = []
  for (const block of vtt.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n')
    const at = lines.findIndex((l) => l.includes('-->'))
    if (at < 0) continue
    const start = vttMs(lines[at]!.split('-->')[0] ?? '')
    const raw = lines.slice(at + 1).join(' ')
    const voice = /<v(?:\.[^ >]*)?\s+([^>]+)>/.exec(raw)
    const speaker = voice ? plain(voice[1] ?? '') || null : null
    const text = plain(raw)
    if (start === null || text === '') continue
    const prev = out[out.length - 1]
    if (prev && prev.speakerId === speaker) prev.sentences.push({ start, text })
    else out.push({ speakerId: speaker, topic: null, sentences: [{ start, text }] })
  }
  return out
}

// ── Finding a meeting's transcripts ───────────────────────────────────────

export interface TeamsTranscriptRef { transcriptId: string; createdAt: Date | null; endAt: Date | null }

export type TeamsLookup =
  | { status: 'ok'; meetingId: string; transcripts: TeamsTranscriptRef[] }
  // Graph refused: the person hasn't reconnected since Teams was chosen, or
  // the tenant admin hasn't consented to the transcript permission.
  | { status: 'no_permission' }
  // No such meeting for this person, or nothing recorded.
  | { status: 'none' }

export function pickMeetingId(body: unknown): string | null {
  const list = rec(body)?.['value']
  if (!Array.isArray(list)) return null
  for (const m of list) {
    const id = str(rec(m)?.['id'])
    if (id) return id
  }
  return null
}

export function pickTranscriptRefs(body: unknown): TeamsTranscriptRef[] {
  const list = rec(body)?.['value']
  if (!Array.isArray(list)) return []
  const out: TeamsTranscriptRef[] = []
  for (const raw of list) {
    const r = rec(raw)
    const transcriptId = str(r?.['id'])
    if (!r || !transcriptId) continue
    out.push({ transcriptId, createdAt: date(r['createdDateTime']), endAt: date(r['endDateTime']) })
  }
  return out
}

export async function findTeamsTranscripts(userId: string, joinUrl: string, accessToken?: string): Promise<TeamsLookup> {
  const token = accessToken ? { accessToken } : {}
  const meeting = await teamsGraphGet(userId, '/me/onlineMeetings', {
    ...token,
    query: { '$filter': `JoinWebUrl eq '${joinUrl.replace(/'/g, "''")}'` },
    allowStatuses: [400, 403, 404],
  })
  if (meeting.status === 403) return { status: 'no_permission' }
  const meetingId = meeting.status === 200 ? pickMeetingId(meeting.body) : null
  if (!meetingId) return { status: 'none' }
  const list = await teamsGraphGet(userId, `/me/onlineMeetings/${encodeURIComponent(meetingId)}/transcripts`, { ...token, allowStatuses: [400, 403, 404] })
  if (list.status === 403) return { status: 'no_permission' }
  if (list.status !== 200) return { status: 'none' }
  return { status: 'ok', meetingId, transcripts: pickTranscriptRefs(list.body) }
}

// ── The index ─────────────────────────────────────────────────────────────

interface TeamsSourceRef { meetingId: string; transcriptId: string; userIds: string[]; eventIds: string[] }

export function parseSourceRef(v: unknown): TeamsSourceRef | null {
  const r = rec(v)
  const meetingId = str(r?.['meetingId'])
  const transcriptId = str(r?.['transcriptId'])
  if (!r || !meetingId || !transcriptId) return null
  const list = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]).filter((x): x is string => typeof x === 'string') : [])
  return { meetingId, transcriptId, userIds: list('userIds'), eventIds: list('eventIds') }
}

interface EventRow {
  id: string
  userId: string
  subject: string | null
  startDatetime: Date
  endDatetime: Date
  organizerName: string | null
  organizerEmail: string | null
  attendees: unknown
  onlineMeetingUrl: string | null
}

const EVENT_COLUMNS = {
  id: outlookEvents.id,
  userId: outlookEvents.userId,
  subject: outlookEvents.subject,
  startDatetime: outlookEvents.startDatetime,
  endDatetime: outlookEvents.endDatetime,
  organizerName: outlookEvents.organizerName,
  organizerEmail: outlookEvents.organizerEmail,
  attendees: outlookEvents.attendees,
  onlineMeetingUrl: outlookEvents.onlineMeetingUrl,
}

// Not all-day, not cancelled, not declined, not Private or Confidential.
const LOOKUP_ALLOWED = and(
  isNotNull(outlookEvents.onlineMeetingUrl),
  eq(outlookEvents.isAllDay, false),
  sql`coalesce(${outlookEvents.isCancelled}, false) = false`,
  sql`coalesce(${outlookEvents.responseStatus}, '') <> 'declined'`,
  sql`lower(coalesce(${outlookEvents.sensitivity}, 'normal')) NOT IN ('private', 'confidential')`,
)

// The transcripts of this occurrence: a recurring meeting is one online
// meeting, so its list holds every occurrence's transcripts.
export function transcriptsOfOccurrence(refs: TeamsTranscriptRef[], start: Date, end: Date): TeamsTranscriptRef[] {
  const lo = start.getTime() - OCCURRENCE_MARGIN_MS
  const hi = end.getTime() + OCCURRENCE_MARGIN_MS
  return refs.filter((r) => {
    const t = r.createdAt?.getTime()
    return t === undefined || (t >= lo && t <= hi)
  })
}

export function eventParties(ev: Pick<EventRow, 'organizerName' | 'organizerEmail' | 'attendees'>, ownEmail: string | null): GongParty[] {
  const parties: GongParty[] = []
  const seen = new Set<string>()
  const add = (name: string | null, email: string | null) => {
    const e = email?.toLowerCase() ?? null
    const key = e ?? (name ? `name:${name.toLowerCase()}` : null)
    if (!key || seen.has(key)) return
    seen.add(key)
    parties.push({ name, email: e, title: null, affiliation: 'unknown', speakerId: null, gongUserId: null })
  }
  add(str(ev.organizerName), str(ev.organizerEmail))
  for (const a of Array.isArray(ev.attendees) ? ev.attendees : []) {
    const r = rec(a)
    if (r) add(str(r['name']), str(r['email']))
  }
  add(null, ownEmail)
  return parties
}

async function linkToActivities(ev: EventRow, callIds: string[], rows: Map<string, { title: string | null; startedAt: Date; durationS: number | null }>): Promise<number> {
  if (callIds.length === 0) return 0
  const acts = await db.select({ id: activities.id }).from(activities)
    .where(and(eq(activities.userId, ev.userId), or(eq(activities.outlookEventId, ev.id), eq(activities.outlookWritebackEventId, ev.id))))
  if (acts.length === 0) return 0
  const dismissed = new Set((await db.select({ a: gongLinkDismissals.activityId, c: gongLinkDismissals.gongCallId }).from(gongLinkDismissals)
    .where(inArray(gongLinkDismissals.activityId, acts.map((a) => a.id)))).map((d) => `${d.a}|${d.c}`))
  let linked = 0
  for (const act of acts) {
    for (const callId of callIds) {
      if (dismissed.has(`${act.id}|${callId}`)) continue
      const row = rows.get(callId)
      if (!row) continue
      const inserted = await db.insert(activityGongCalls).values({
        activityId: act.id,
        gongCallId: callId,
        title: row.title,
        url: null,
        startedAt: row.startedAt,
        durationS: row.durationS,
        linkMethod: 'calendar_event',
        matchScore: 100,
        linkedBy: null,
      }).onConflictDoNothing().returning({ id: activityGongCalls.id })
      linked += inserted.length
    }
  }
  return linked
}

export interface TeamsEventResult { status: TeamsLookup['status']; found: number; linked: number }

// Looks one meeting up as the person whose calendar it is on, indexes what
// it finds and, with Link calls automatically on, links it to the activity
// logged from that meeting.
export async function indexTeamsEvent(ev: EventRow, opts: { accessToken?: string; autoLink: boolean; now?: Date }): Promise<TeamsEventResult> {
  const now = opts.now ?? new Date()
  if (!ev.onlineMeetingUrl) return { status: 'none', found: 0, linked: 0 }
  const lookup = await findTeamsTranscripts(ev.userId, ev.onlineMeetingUrl, opts.accessToken)
  await db.update(outlookEvents).set({ teamsCheckedAt: now }).where(eq(outlookEvents.id, ev.id))
  if (lookup.status !== 'ok') return { status: lookup.status, found: 0, linked: 0 }
  const refs = transcriptsOfOccurrence(lookup.transcripts, ev.startDatetime, ev.endDatetime)
  if (refs.length === 0) return { status: 'ok', found: 0, linked: 0 }

  const [me] = await db.select({ email: users.email }).from(users).where(eq(users.id, ev.userId)).limit(1)
  const parties = eventParties(ev, me?.email ?? null)
  const partyEmails = [...new Set(parties.map((p) => p.email).filter((e): e is string => !!e))]
  const snapshots = new Map<string, { title: string | null; startedAt: Date; durationS: number | null }>()
  for (const r of refs) {
    const id = teamsCallId(lookup.meetingId, r.transcriptId)
    const startedAt = r.createdAt ?? ev.startDatetime
    const ms = r.endAt && r.createdAt ? r.endAt.getTime() - r.createdAt.getTime() : ev.endDatetime.getTime() - ev.startDatetime.getTime()
    const durationS = ms > 0 ? Math.round(ms / 1000) : null
    const [existing] = await db.select({ sourceRef: gongCalls.sourceRef, partyEmails: gongCalls.partyEmails, parties: gongCalls.parties, calendarEventId: gongCalls.calendarEventId })
      .from(gongCalls).where(eq(gongCalls.id, id)).limit(1)
    const before = parseSourceRef(existing?.sourceRef)
    const sourceRef: TeamsSourceRef = {
      meetingId: lookup.meetingId,
      transcriptId: r.transcriptId,
      userIds: [...new Set([...(before?.userIds ?? []), ev.userId])],
      eventIds: [...new Set([...(before?.eventIds ?? []), ev.id])],
    }
    if (existing) {
      // Someone else on the same meeting found it first: add this person.
      const merged = [...((existing.parties ?? []) as GongParty[])]
      for (const p of parties) if (p.email && !merged.some((m) => m.email === p.email)) merged.push(p)
      await db.update(gongCalls).set({
        sourceRef,
        parties: merged,
        partyEmails: [...new Set([...existing.partyEmails, ...partyEmails])],
        indexedAt: now,
      }).where(eq(gongCalls.id, id))
    } else {
      await db.insert(gongCalls).values({
        id,
        workspaceId: null,
        title: ev.subject,
        url: null,
        scheduledAt: ev.startDatetime,
        startedAt,
        durationS,
        scope: null,
        isPrivate: false,
        calendarEventId: ev.id,
        primaryUserId: ev.organizerEmail?.toLowerCase() ?? null,
        parties,
        partyEmails,
        partyUserIds: [],
        crmObjects: [],
        crmObjectIds: [],
        sourceRef,
        indexedAt: now,
      }).onConflictDoNothing()
    }
    snapshots.set(id, { title: ev.subject, startedAt, durationS })
  }
  const linked = opts.autoLink ? await linkToActivities(ev, [...snapshots.keys()], snapshots) : 0
  return { status: 'ok', found: snapshots.size, linked }
}

// This event already has an indexed transcript, found through anyone.
function alreadyIndexed() {
  return sql`EXISTS (SELECT 1 FROM gong_calls c WHERE c.id LIKE ${TEAMS_CALL_PREFIX + '%'} AND c.source_ref->'eventIds' @> to_jsonb(${outlookEvents.id}::text))`
}

export interface TeamsIndexResult { meetings: number; found: number; linked: number; noPermission: number }

// One pass over the meetings that ended lately and have no transcript yet.
export async function indexTeamsTranscripts(now: number = Date.now()): Promise<TeamsIndexResult> {
  const cfg = await getTeamsTranscriptsConfig()
  const due = await db.select(EVENT_COLUMNS).from(outlookEvents).where(and(
    LOOKUP_ALLOWED,
    lt(outlookEvents.endDatetime, new Date(now - SETTLE_MS)),
    gte(outlookEvents.endDatetime, new Date(now - LOOKBACK_MS)),
    or(
      isNull(outlookEvents.teamsCheckedAt),
      and(
        sql`${outlookEvents.teamsCheckedAt} < ${outlookEvents.endDatetime} + interval '48 hours'`,
        lt(outlookEvents.teamsCheckedAt, new Date(now - RECHECK_EVERY_MS)),
      ),
    ),
    sql`NOT ${alreadyIndexed()}`,
  )).orderBy(desc(outlookEvents.endDatetime)).limit(MAX_EVENTS_PER_PASS)

  const result: TeamsIndexResult = { meetings: 0, found: 0, linked: 0, noPermission: 0 }
  // A person Graph refuses, or with no working connection, is skipped for
  // the rest of the pass: their other meetings would be refused too.
  const skip = new Set<string>()
  const tokens = new Map<string, string>()
  for (const ev of due) {
    if (skip.has(ev.userId)) continue
    let token = tokens.get(ev.userId)
    if (!token) {
      const fresh = await teamsAccessToken(ev.userId)
      if (!fresh || teamsAccessOf(fresh) === 'missing') {
        skip.add(ev.userId)
        if (fresh) result.noPermission++
        continue
      }
      token = fresh
      tokens.set(ev.userId, token)
    }
    let one: TeamsEventResult
    try {
      one = await indexTeamsEvent(ev, { accessToken: token, autoLink: cfg.autoLink, now: new Date(now) })
    } catch (err) {
      if (err instanceof TeamsError && err.code === 'errors.teams_transcripts.no_permission') { skip.add(ev.userId); result.noPermission++; continue }
      throw err
    }
    result.meetings++
    if (one.status === 'no_permission') { skip.add(ev.userId); result.noPermission++; continue }
    result.found += one.found
    result.linked += one.linked
  }
  // Rows past the lookback leave the index; links keep their snapshot.
  await db.delete(gongCalls).where(and(providerCallScope('teams', gongCalls.id), lt(gongCalls.startedAt, new Date(now - GONG_INDEX_LOOKBACK_DAYS * DAY_MS))))
  await db.insert(systemSettings).values({ key: STATE_KEY, value: { lastRunAt: new Date(now).toISOString() } })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: { lastRunAt: new Date(now).toISOString() }, updatedAt: new Date() } })
  return result
}

// When the Transcripts tab opens on an activity logged from a Teams meeting
// that has no transcript indexed yet: look that one meeting up now, as the
// activity's owner, instead of waiting for the next pass. At most once every
// five minutes per meeting. Never throws.
export async function checkActivityMeetingNow(act: { userId: string; outlookEventIds: string[] }, now: number = Date.now()): Promise<void> {
  if (act.outlookEventIds.length === 0) return
  try {
    const events = await db.select(EVENT_COLUMNS).from(outlookEvents).where(and(
      LOOKUP_ALLOWED,
      eq(outlookEvents.userId, act.userId),
      inArray(outlookEvents.id, act.outlookEventIds),
      lt(outlookEvents.endDatetime, new Date(now)),
      gte(outlookEvents.endDatetime, new Date(now - LOOKBACK_MS)),
      or(isNull(outlookEvents.teamsCheckedAt), lt(outlookEvents.teamsCheckedAt, new Date(now - 5 * MIN_MS))),
      sql`NOT ${alreadyIndexed()}`,
    )).limit(2)
    if (events.length === 0) return
    const cfg = await getTeamsTranscriptsConfig()
    for (const ev of events) await indexTeamsEvent(ev, { autoLink: cfg.autoLink, now: new Date(now) })
  } catch {
    // The tab still lists what is indexed.
  }
}

// ── Reading a transcript ──────────────────────────────────────────────────

// Null when the call left the index, nobody who can read it still has a
// working connection, or Teams has no transcript for it any more.
export async function fetchTeamsTranscript(callId: string): Promise<GongTranscriptMonologue[] | null> {
  const [row] = await db.select({ sourceRef: gongCalls.sourceRef }).from(gongCalls).where(eq(gongCalls.id, callId)).limit(1)
  const ref = parseSourceRef(row?.sourceRef)
  if (!ref) return null
  const path = `/me/onlineMeetings/${encodeURIComponent(ref.meetingId)}/transcripts/${encodeURIComponent(ref.transcriptId)}/content`
  let failure: unknown = null
  for (const userId of ref.userIds) {
    try {
      const res = await teamsGraphGet(userId, path, { query: { '$format': 'text/vtt' }, as: 'text', allowStatuses: [403, 404] })
      if (res.status !== 200) continue
      const monologues = parseTeamsVtt(res.text)
      if (monologues.length > 0) return monologues
    } catch (err) {
      failure = err
    }
  }
  if (failure instanceof TeamsError && failure.code !== 'errors.teams_transcripts.not_connected' && failure.code !== 'errors.teams_transcripts.no_permission') throw failure
  return null
}

// ── Status, job ───────────────────────────────────────────────────────────

export async function getTeamsIndexStatus(): Promise<{ indexedTranscripts: number; lastIndexedAt: string | null; connectedUsers: number }> {
  const [calls] = await db.select({ n: sql<number>`count(*)` }).from(gongCalls).where(providerCallScope('teams', gongCalls.id))
  const [people] = await db.select({ n: sql<number>`count(*)` }).from(userIntegrations)
    .where(and(eq(userIntegrations.provider, 'microsoft'), isNotNull(userIntegrations.accessTokenEncrypted)))
  const [state] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, STATE_KEY)).limit(1)
  const last = (state?.value as Record<string, unknown> | undefined)?.['lastRunAt']
  return { indexedTranscripts: Number(calls?.n ?? 0), lastIndexedAt: typeof last === 'string' ? last : null, connectedUsers: Number(people?.n ?? 0) }
}

export async function runTeamsTranscriptIndex(opts: { source?: 'scheduled' | 'manual' } = {}): Promise<TeamsIndexResult | null> {
  if (!(await isTranscriptProviderLive('teams'))) return null
  const startedAt = new Date()
  try {
    const result = await indexTeamsTranscripts()
    // A quiet pass records no run row, the same rule as the other pollers.
    if (result.found > 0 || result.linked > 0 || opts.source === 'manual') {
      await writeRun('teams_transcript_index', startedAt, 'ok', `${result.found} transcripts found`, { ...result, source: opts.source ?? 'scheduled' })
    }
    return result
  } catch (err) {
    const code = err instanceof TeamsError ? err.code : err instanceof Error ? err.message : String(err)
    await writeRun('teams_transcript_index', startedAt, 'error', code, { source: opts.source ?? 'scheduled' })
    throw err
  }
}

let stopFn: (() => void) | null = null
export function startTeamsTranscriptIndexWorker(): void {
  if (stopFn) return
  stopFn = scheduleJob('teams_transcript_index', 15 * 60 * 1000, async () => {
    await runTeamsTranscriptIndex().catch(() => {})
  }, { firstRunDelayMs: 7 * 60 * 1000 })
}
