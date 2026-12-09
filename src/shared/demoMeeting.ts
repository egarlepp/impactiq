// The Outlook meeting a demo is for (docs/demos.md, phase 3). A presenter
// picks one of their own upcoming meetings on the Plan a Demo form, and the
// meeting's time and length become the demo's. A demo with no meeting can ask
// for a block on the presenter's own calendar instead; nobody is invited.
// Pure types and helpers, shared by the routes and the form.
import { MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from './demoPlan.js'

/** How far ahead the form offers meetings, in days. */
export const DEMO_MEETING_DAYS_AHEAD = 14
/** How far back, so a meeting that started earlier today is still offered. */
export const DEMO_MEETING_HOURS_BACK = 12
/** The most meetings the form is sent. */
export const DEMO_MEETING_CHOICES_MAX = 200
/** Outlook event ids are opaque; only their length is checked. */
export const DEMO_MEETING_ID_MAX = 1024

/** One of the caller's own Outlook meetings, as the form offers it. */
export interface DemoMeetingChoice {
  id: string
  /** Null for a meeting marked private or confidential in Outlook: its subject is never sent. */
  subject: string | null
  isPrivate: boolean
  start: string
  end: string
  /** The meeting's length, kept inside what a demo allows. */
  minutes: number
  /** One of the caller's demos already on this meeting, if any. */
  demoId: string | null
  /** v1.576.0: the caller's own activity logged from this meeting, if any, with its type. */
  activity: DemoMeetingActivity | null
}

/** The activity logged from a meeting, as the meeting list shows it (v1.576.0). */
export interface DemoMeetingActivity {
  id: string
  typeName: string | null
  typeColor: string | null
  typeIcon: string | null
  /** The activity's type is a demo type (the checkbox on Activity Types): only those can be planned on. */
  isDemoType: boolean
  /** The demo already planned from this activity, if any. */
  demoId: string | null
}

/**
 * What Plan a Demo starts from when it is opened from a suggested meeting on
 * the Activities page. Handed over in the router's state, never in the URL.
 */
export interface DemoMeetingPrefill {
  id: string
  /** Null for a private meeting: its subject is not carried along. */
  title: string | null
  start: string
  end: string
  /** What the suggested card showed about the meeting, for the form's left column and deal bar. */
  context?: DemoMeetingContext
}

/** A suggested meeting's card, as Plan a Demo shows it in its left column. */
export interface DemoMeetingContext {
  typeName: string | null
  typeColor: string | null
  meetingOwner: string | null
  attendees: { name: string; email: string | null }[]
  /** The Opportunity or Account the card suggested (or the person chose there). */
  crm: { type: 'Opportunity' | 'Account'; id: string; name: string; accountName: string | null; accountId: string | null } | null
}

const MEETING_CONTEXT_ATTENDEES_MAX = 200

/** A meeting context handed over in router state, kept only where every field has the right shape. */
export function readMeetingContext(v: unknown): DemoMeetingContext | null {
  if (typeof v !== 'object' || v === null) return null
  const m = v as Record<string, unknown>
  const text = (x: unknown, max = 255): string | null => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null)
  const attendees = Array.isArray(m['attendees'])
    ? m['attendees'].slice(0, MEETING_CONTEXT_ATTENDEES_MAX).flatMap((a): { name: string; email: string | null }[] => {
      if (typeof a !== 'object' || a === null) return []
      const r = a as Record<string, unknown>
      const email = text(r['email'], 320)
      const name = text(r['name']) ?? email
      return name ? [{ name, email }] : []
    })
    : []
  let crm: DemoMeetingContext['crm'] = null
  if (typeof m['crm'] === 'object' && m['crm'] !== null) {
    const c = m['crm'] as Record<string, unknown>
    const id = text(c['id'])
    const name = text(c['name'])
    if ((c['type'] === 'Opportunity' || c['type'] === 'Account') && id && name) crm = { type: c['type'], id, name, accountName: text(c['accountName']), accountId: c['type'] === 'Opportunity' ? text(c['accountId']) : null }
  }
  const color = text(m['typeColor'], 32)
  return {
    typeName: text(m['typeName']),
    typeColor: color && /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : null,
    meetingOwner: text(m['meetingOwner']),
    attendees,
    crm,
  }
}

export function isDemoMeetingPrefill(v: unknown): v is DemoMeetingPrefill {
  if (typeof v !== 'object' || v === null) return false
  const m = v as Record<string, unknown>
  return typeof m['id'] === 'string' && m['id'].length > 0 && m['id'].length <= DEMO_MEETING_ID_MAX
    && (m['title'] === null || typeof m['title'] === 'string')
    && typeof m['start'] === 'string' && !Number.isNaN(Date.parse(m['start']))
    && typeof m['end'] === 'string' && !Number.isNaN(Date.parse(m['end']))
}

/** What the form needs to know about the caller's calendar. */
export interface DemoMeetingMeta {
  /** A calendar is connected (or sample data stands in for one). */
  connected: boolean
  /** ImpactIQ may add events to the caller's calendar (My Settings, Outlook write-back). */
  canWrite: boolean
}

/** What happened to the calendar block when a demo was saved. */
export type DemoCalendarResult = 'created' | 'updated' | 'removed' | 'failed' | 'reconnect'

/** The fields of a calendar event that decide whether it can be a demo's meeting. */
export interface MeetingCandidate {
  isAllDay?: boolean | null
  isCancelled?: boolean | null
  responseStatus?: string | null
}

/** A meeting the presenter could demo in: not all day, not cancelled, not declined. */
export function isPickableMeeting(ev: MeetingCandidate): boolean {
  return !ev.isAllDay && !ev.isCancelled && ev.responseStatus !== 'declined'
}

/** The demo length a meeting's start and end give, kept inside what a demo allows. */
export function meetingMinutesBetween(start: string | Date, end: string | Date): number {
  const s = start instanceof Date ? start.getTime() : Date.parse(start)
  const e = end instanceof Date ? end.getTime() : Date.parse(end)
  const minutes = Number.isNaN(s) || Number.isNaN(e) ? MIN_MEETING_MINUTES : Math.round((e - s) / 60_000)
  return Math.min(MAX_MEETING_MINUTES, Math.max(MIN_MEETING_MINUTES, minutes))
}

/** The window of meetings the form offers, from a little before now. */
export function demoMeetingWindow(now: Date = new Date()): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() - DEMO_MEETING_HOURS_BACK * 3_600_000),
    to: new Date(now.getTime() + DEMO_MEETING_DAYS_AHEAD * 86_400_000),
  }
}

export interface DemoMeetingDay {
  /** Local calendar day, yyyy-MM-dd. */
  day: string
  meetings: DemoMeetingChoice[]
}

/** Meetings by local day, earliest first. `dayOf` turns a start time into the viewer's own calendar day. */
export function groupMeetingsByDay(meetings: readonly DemoMeetingChoice[], dayOf: (iso: string) => string): DemoMeetingDay[] {
  const sorted = [...meetings].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const out: DemoMeetingDay[] = []
  for (const m of sorted) {
    const day = dayOf(m.start)
    const last = out[out.length - 1]
    if (last && last.day === day) last.meetings.push(m)
    else out.push({ day, meetings: [m] })
  }
  return out
}
