// How the Demos page arranges demos (v1.495.0): the list's groups, the metric
// cards and the leaders' board. Everything is worked out from the demos the
// page already has, in the reader's own timezone.
import { demoPhase, type DemoSummary } from './demoRecord.js'

type Timed = Pick<DemoSummary, 'status' | 'scheduledStart' | 'meetingMinutes'> & Partial<Pick<DemoSummary, 'runStartedAt' | 'runEndedAt'>>

const startMs = (d: Pick<DemoSummary, 'scheduledStart'>): number | null => {
  if (!d.scheduledStart) return null
  const ms = Date.parse(d.scheduledStart)
  return Number.isNaN(ms) ? null : ms
}

const isClosed = (d: Pick<DemoSummary, 'status'>): boolean => d.status === 'completed' || d.status === 'abandoned'

/**
 * A demo that has no review yet and is over: its run was ended, or it was
 * never run and its meeting has ended. A run still going is not waiting for a
 * review, even when it runs past the meeting's end.
 */
export function demoNeedsReview(d: Timed, now: Date = new Date()): boolean {
  if (isClosed(d)) return false
  if (d.runEndedAt) return true
  if (d.runStartedAt) return false
  return demoPhase(d.scheduledStart, d.meetingMinutes, now) === 'review'
}

/** A demo being presented now: its run was started and not ended. */
export const demoIsRunning = (d: Pick<DemoSummary, 'runStartedAt' | 'runEndedAt'>): boolean => !!d.runStartedAt && !d.runEndedAt

/** A demo being presented is live or paused (v1.551.0), with the seconds it has been so. */
export interface DemoLiveState { state: 'live' | 'paused'; seconds: number }

/**
 * Live or paused, for the pill on a demo in progress. Paused counts from when the pause began; live counts the time
 * presented since the start, less every pause (the run keeps no time for the last resume). Null when not running.
 */
export function demoLiveState(
  d: Pick<DemoSummary, 'runStartedAt' | 'runEndedAt'> & Partial<Pick<DemoSummary, 'runPausedAt' | 'runPausedSeconds'>>,
  now: Date = new Date(),
): DemoLiveState | null {
  if (!demoIsRunning(d) || !d.runStartedAt) return null
  const at = now.getTime()
  const pausedAt = d.runPausedAt ? Date.parse(d.runPausedAt) : NaN
  if (Number.isFinite(pausedAt)) return { state: 'paused', seconds: Math.max(0, Math.round((at - pausedAt) / 1000)) }
  const started = Date.parse(d.runStartedAt)
  if (!Number.isFinite(started)) return null
  return { state: 'live', seconds: Math.max(0, Math.round((at - started) / 1000 - (d.runPausedSeconds ?? 0))) }
}

/**
 * The demos being presented now (v1.550.0), the run started last first. The Demos list keeps them in their own In
 * progress group, so a presenter who left the presenter view can find the demo again.
 */
export function runningDemos<T extends Timed>(demos: readonly T[]): T[] {
  const started = (d: T): number => (d.runStartedAt ? Date.parse(d.runStartedAt) : 0)
  return demos
    .filter((d) => !isClosed(d) && demoIsRunning({ runStartedAt: d.runStartedAt ?? null, runEndedAt: d.runEndedAt ?? null }))
    .sort((a, b) => started(b) - started(a))
}

/**
 * Where a demo stands, for its pill, its status icon and its card edge (v1.544.0): one of six, worked out the same
 * way everywhere. `soon` is a planned demo inside the hour before its start.
 */
export type DemoCardStatus = 'planned' | 'soon' | 'running' | 'review' | 'reviewed' | 'abandoned'

export function demoCardStatus(d: Timed, now: Date = new Date()): DemoCardStatus {
  if (d.status === 'completed') return 'reviewed'
  if (d.status === 'abandoned') return 'abandoned'
  if (demoNeedsReview(d, now)) return 'review'
  if (d.status === 'in_progress') return 'running'
  return demoPhase(d.scheduledStart, d.meetingMinutes, now) === 'start' ? 'soon' : 'planned'
}

/** A demo that is over and done with (reviewed or abandoned): the list grays it out. */
export const demoCardIsDone = (s: DemoCardStatus): boolean => s === 'reviewed' || s === 'abandoned'

/**
 * What the Start Demo button in a demo's header shows (v1.544.0): `start` and `resume` are live; once the demo is
 * over the button stays in place but grayed out, with the reason on hover. `over` is a meeting that ended with
 * no run (changing the meeting time brings Start back), `presented` a run that was ended, `completed` a reviewed
 * demo. An abandoned demo shows no button.
 */
export type DemoStartState = 'start' | 'resume' | 'over' | 'presented' | 'completed' | 'none'

export function demoStartState(d: Timed, now: Date = new Date()): DemoStartState {
  if (d.status === 'abandoned') return 'none'
  if (d.status === 'completed') return 'completed'
  if (demoIsRunning({ runStartedAt: d.runStartedAt ?? null, runEndedAt: d.runEndedAt ?? null })) return 'resume'
  if (d.runEndedAt) return 'presented'
  if (demoNeedsReview(d, now)) return 'over'
  return d.status === 'planned' ? 'start' : 'none'
}

/** When the demo's meeting ends: its start plus its length (an hour when none is set). Null with no time. */
export function demoMeetingEnd(d: Pick<DemoSummary, 'scheduledStart' | 'meetingMinutes'>): Date | null {
  const ms = startMs(d)
  return ms === null ? null : new Date(ms + (d.meetingMinutes ?? 60) * 60_000)
}

/** A demo still to come: not closed, and its meeting has not ended (or has no time yet). */
export function demoIsUpcoming(d: Timed, now: Date = new Date()): boolean {
  return !isClosed(d) && !demoNeedsReview(d, now)
}

const dayStart = (now: Date): number => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
const DAY_MS = 86_400_000

/** Monday 00:00 of the reader's week, and the Monday after. */
export function weekBounds(now: Date): { start: number; end: number } {
  const today = dayStart(now)
  const sinceMonday = (now.getDay() + 6) % 7
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday).getTime()
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday + 7).getTime()
  return { start: Math.min(start, today), end }
}

/** The fiscal calendar set in Admin (Workplace, Fiscal Year): calendar quarters, or three-month blocks from a start month. */
export interface DemoQuarterConfig { mode: 'calendar' | 'fiscal'; startMonth: number }

/** The quarter "now" falls in, under the app's fiscal calendar (calendar quarters when none is given). */
export function quarterBounds(now: Date, cfg?: DemoQuarterConfig): { start: number; end: number } {
  const first = cfg && cfg.mode === 'fiscal' && cfg.startMonth >= 1 && cfg.startMonth <= 12 ? cfg.startMonth - 1 : 0
  const intoYear = (now.getMonth() - first + 12) % 12
  const startMonth = now.getMonth() - (intoYear % 3)
  return { start: new Date(now.getFullYear(), startMonth, 1).getTime(), end: new Date(now.getFullYear(), startMonth + 3, 1).getTime() }
}

/** The quarter before the one "now" falls in, under the same calendar. */
export function previousQuarterBounds(now: Date, cfg?: DemoQuarterConfig): { start: number; end: number } {
  const current = new Date(quarterBounds(now, cfg).start)
  return { start: new Date(current.getFullYear(), current.getMonth() - 3, 1).getTime(), end: current.getTime() }
}

/** The quarter after the one "now" falls in, under the same calendar. */
export function nextQuarterBounds(now: Date, cfg?: DemoQuarterConfig): { start: number; end: number } {
  const next = new Date(quarterBounds(now, cfg).end)
  return { start: next.getTime(), end: new Date(next.getFullYear(), next.getMonth() + 3, 1).getTime() }
}

/** Soonest first for what is still to come, newest first for what has passed; demos with no time last. */
function byTime<T extends Pick<DemoSummary, 'scheduledStart'>>(list: T[], direction: 'asc' | 'desc'): T[] {
  return [...list].sort((a, b) => {
    const x = startMs(a), y = startMs(b)
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return direction === 'asc' ? x - y : y - x
  })
}

/** One month that has demos, with the first of the month (local, ms) as its key. */
export interface DemoMonthGroup<T> { monthStart: number; demos: T[] }

export interface DemoDateGroups<T> {
  today: T[]
  /** The rest of this week. */
  week: T[]
  /** The rest of this quarter (the app's fiscal calendar), the current month first. */
  quarter: DemoMonthGroup<T>[]
  next: DemoMonthGroup<T>[]
  /** After the next quarter, soonest month first. */
  later: DemoMonthGroup<T>[]
  /** The quarter before this one, newest month first. */
  previous: DemoMonthGroup<T>[]
  /** Every quarter before that, newest month first. */
  past: DemoMonthGroup<T>[]
  /** No meeting time: by the month the demo was created, newest first. */
  noTime: DemoMonthGroup<T>[]
}

type Dated = Pick<DemoSummary, 'scheduledStart' | 'createdAt'>

const monthStartOf = (ms: number): number => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), 1).getTime() }

function byMonth<T>(list: readonly T[], msOf: (d: T) => number, direction: 'asc' | 'desc'): DemoMonthGroup<T>[] {
  const sign = direction === 'asc' ? 1 : -1
  const months = new Map<number, T[]>()
  for (const d of [...list].sort((a, b) => sign * (msOf(a) - msOf(b)))) {
    const key = monthStartOf(msOf(d))
    const month = months.get(key)
    if (month) month.push(d)
    else months.set(key, [d])
  }
  return [...months].map(([monthStart, demos]) => ({ monthStart, demos }))
}

/** Today and the rest of this week, then every other demo by quarter and month; demos with no meeting time last. */
export function groupDemosByDate<T extends Dated>(demos: readonly T[], now: Date = new Date(), fiscal?: DemoQuarterConfig): DemoDateGroups<T> {
  const today = dayStart(now)
  const week = weekBounds(now)
  const quarter = quarterBounds(now, fiscal)
  const nextEnd = nextQuarterBounds(now, fiscal).end
  const previousStart = previousQuarterBounds(now, fiscal).start
  const out = { today: [] as T[], week: [] as T[], quarter: [] as T[], next: [] as T[], later: [] as T[], previous: [] as T[], past: [] as T[], noTime: [] as T[] }
  for (const d of demos) {
    const ms = startMs(d)
    if (ms === null) out.noTime.push(d)
    else if (ms >= today && ms < today + DAY_MS) out.today.push(d)
    else if (ms >= week.start && ms < week.end) out.week.push(d)
    else if (ms >= nextEnd) out.later.push(d)
    else if (ms >= quarter.end) out.next.push(d)
    else if (ms >= quarter.start) out.quarter.push(d)
    else if (ms >= previousStart) out.previous.push(d)
    else out.past.push(d)
  }
  const at = (d: T): number => startMs(d) ?? 0
  // The current month first, then the months still to come, then the ones behind.
  const thisMonth = monthStartOf(now.getTime())
  const behind = (d: T): boolean => monthStartOf(at(d)) < thisMonth
  return {
    today: byTime(out.today, 'asc'),
    week: byTime(out.week, 'asc'),
    quarter: [...byMonth(out.quarter.filter((d) => !behind(d)), at, 'asc'), ...byMonth(out.quarter.filter(behind), at, 'desc')],
    next: byMonth(out.next, at, 'asc'),
    later: byMonth(out.later, at, 'asc'),
    previous: byMonth(out.previous, at, 'desc'),
    past: byMonth(out.past, at, 'desc'),
    noTime: byMonth(out.noTime, (d) => Date.parse(d.createdAt), 'desc'),
  }
}

/** The demos of the week `weeksAhead` weeks from now (0 is this week), soonest first, with the week's bounds. */
export function demosInWeek<T extends Pick<DemoSummary, 'scheduledStart'>>(demos: readonly T[], weeksAhead: number, now: Date = new Date()): { start: number; end: number; demos: T[] } {
  const { start, end } = weekBounds(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7 * weeksAhead))
  const inWeek = demos.filter((d) => { const ms = startMs(d); return ms !== null && ms >= start && ms < end })
  return { start, end, demos: byTime(inWeek, 'asc') }
}

/** How many weeks ahead the next week with a demo is, past `weeksAhead`; null when no demo is booked later. */
export function nextDemoWeek(demos: readonly Pick<DemoSummary, 'scheduledStart'>[], weeksAhead: number, now: Date = new Date()): number | null {
  const weeks = demoWeeksAhead(demos, now).filter((w) => w > weeksAhead)
  return weeks.length > 0 ? Math.min(...weeks) : null
}

/** The furthest week ahead with a demo, where the list's forward arrow stops; 0 when nothing is booked after this week. */
export const lastDemoWeek = (demos: readonly Pick<DemoSummary, 'scheduledStart'>[], now: Date = new Date()): number =>
  Math.max(0, ...demoWeeksAhead(demos, now))

function demoWeeksAhead(demos: readonly Pick<DemoSummary, 'scheduledStart'>[], now: Date): number[] {
  const thisWeek = weekBounds(now).start
  // Rounded, since a week with a clock change in it is an hour short or long.
  return demos.flatMap((d) => { const ms = startMs(d); return ms === null ? [] : [Math.round((weekBounds(new Date(ms)).start - thisWeek) / (7 * DAY_MS))] })
}

/** The demo a page opens by itself: the first one in the order the list shows them. */
export function firstDemoByDate<T extends Dated>(demos: readonly T[], now: Date = new Date(), fiscal?: DemoQuarterConfig): T | null {
  const g = groupDemosByDate(demos, now, fiscal)
  const months = [...g.quarter, ...g.next, ...g.later, ...g.previous, ...g.past, ...g.noTime]
  return g.today[0] ?? g.week[0] ?? months[0]?.demos[0] ?? null
}

export type DemoStatusGroup = 'upcoming' | 'needs_review' | 'past'

export function groupDemosByStatus<T extends Timed>(demos: readonly T[], now: Date = new Date()): Record<DemoStatusGroup, T[]> {
  const out: Record<DemoStatusGroup, T[]> = { upcoming: [], needs_review: [], past: [] }
  for (const d of demos) {
    if (isClosed(d)) out.past.push(d)
    else if (demoNeedsReview(d, now)) out.needs_review.push(d)
    else out.upcoming.push(d)
  }
  return { upcoming: byTime(out.upcoming, 'asc'), needs_review: byTime(out.needs_review, 'desc'), past: byTime(out.past, 'desc') }
}

export type DemoBoardColumn = 'planning' | 'ready' | 'needs_review' | 'reviewed'
export const DEMO_BOARD_COLUMNS: readonly DemoBoardColumn[] = ['planning', 'ready', 'needs_review', 'reviewed']

/**
 * The leaders' board: Ready is a demo that starts today or is inside the hour
 * before its start, Planning is every other demo still to come.
 */
export function demoBoardColumn(d: Timed, now: Date = new Date()): DemoBoardColumn {
  if (isClosed(d)) return 'reviewed'
  if (demoNeedsReview(d, now)) return 'needs_review'
  const ms = startMs(d)
  const today = dayStart(now)
  const startsToday = ms !== null && ms >= today && ms < today + DAY_MS
  return startsToday || demoPhase(d.scheduledStart, d.meetingMinutes, now) === 'start' ? 'ready' : 'planning'
}

/**
 * The same four states for the demo icon on an Activities card (v1.509.2), which
 * has the meeting's times and two flags from the server instead of the demo itself.
 */
export function demoCardStage(d: { reviewed: boolean; needsReview: boolean; start: string }, now: Date = new Date()): DemoBoardColumn {
  if (d.reviewed) return 'reviewed'
  if (d.needsReview) return 'needs_review'
  const ms = Date.parse(d.start)
  if (Number.isNaN(ms)) return 'planning'
  const today = dayStart(now)
  return ms < today + DAY_MS ? 'ready' : 'planning'
}

export function groupDemosForBoard<T extends Timed>(demos: readonly T[], now: Date = new Date()): Record<DemoBoardColumn, T[]> {
  const out: Record<DemoBoardColumn, T[]> = { planning: [], ready: [], needs_review: [], reviewed: [] }
  for (const d of demos) out[demoBoardColumn(d, now)].push(d)
  return { planning: byTime(out.planning, 'asc'), ready: byTime(out.ready, 'asc'), needs_review: byTime(out.needs_review, 'desc'), reviewed: byTime(out.reviewed, 'desc') }
}

export interface DemoMetrics {
  /** Demos still to come. */
  upcoming: number
  /** Minutes until the next demo starts; 0 when one is running; null when none has a time. */
  minutesToNext: number | null
  needsReview: number
  /** Demos reviewed today. */
  completedToday: number
  /** Hours of demos whose meeting falls in this week (Monday to Sunday). */
  hoursThisWeek: number
  /**
   * Influenced Pipeline: ACV of the open Opportunities behind the demos done this week: the meeting fell in this week
   * and has ended, the demo was not abandoned, a No-Show or Cancelled, and the Opportunity's stage counts as pipeline
   * (src/shared/stageOutcomes.ts). Each Opportunity counts once, at its highest ACV.
   */
  pipelineThisWeek: number
  /**
   * Impacted ACV: ACV of the Opportunities with a demo done (any week) that closed won this calendar month, by their
   * close date. Each Opportunity counts once, at its highest ACV.
   */
  impactedThisMonth: number
  /** The same for Opportunities that closed lost this month; shown beside Impacted ACV, never added to it. */
  lostThisMonth: number
  /** Demos whose meeting falls in this quarter of the app's fiscal calendar, and their hours. */
  quarterDemos: number
  quarterHours: number
}

type Measured = Timed & Pick<DemoSummary, 'reviewedAt' | 'effortHours'> & Partial<Pick<DemoSummary, 'pipeline' | 'disposition'>>

/** yyyy-MM of the reader's local month, to compare with a CRM close date (a plain yyyy-MM-dd date). */
const monthKey = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

/** A demo's hours: the linked activity's logged effort when there is one, otherwise the meeting length. */
export function demoHours(d: Pick<DemoSummary, 'effortHours' | 'meetingMinutes'>): number {
  return d.effortHours ?? (d.meetingMinutes ?? 0) / 60
}

export function demoMetrics(demos: readonly Measured[], now: Date = new Date(), fiscal?: DemoQuarterConfig): DemoMetrics {
  const today = dayStart(now)
  const week = weekBounds(now)
  const quarter = quarterBounds(now, fiscal)
  const m: DemoMetrics = { upcoming: 0, minutesToNext: null, needsReview: 0, completedToday: 0, hoursThisWeek: 0, pipelineThisWeek: 0, impactedThisMonth: 0, lostThisMonth: 0, quarterDemos: 0, quarterHours: 0 }
  const pipeline = new Map<string, number>()
  const revenue = new Map<string, number>()
  const lost = new Map<string, number>()
  const month = monthKey(now)
  for (const d of demos) {
    const ms = startMs(d)
    if (demoNeedsReview(d, now)) m.needsReview += 1
    else if (demoIsUpcoming(d, now)) {
      m.upcoming += 1
      if (ms !== null) {
        const minutes = Math.max(0, Math.round((ms - now.getTime()) / 60_000))
        if (m.minutesToNext === null || minutes < m.minutesToNext) m.minutesToNext = minutes
      }
    }
    if (d.reviewedAt) {
      const at = Date.parse(d.reviewedAt)
      if (at >= today && at < today + DAY_MS) m.completedToday += 1
    }
    if (d.status === 'abandoned' || ms === null) continue
    if (ms >= week.start && ms < week.end) m.hoursThisWeek += demoHours(d)
    const held = !!d.pipeline && d.disposition !== 'no_show' && d.disposition !== 'cancelled' && demoPhase(d.scheduledStart, d.meetingMinutes, now) === 'review'
    if (held && d.pipeline) {
      const p = d.pipeline
      if (p.stage === 'open' && ms >= week.start && ms < week.end) pipeline.set(p.key, Math.max(pipeline.get(p.key) ?? 0, p.acv))
      if (p.stage === 'won' && p.closeDate?.slice(0, 7) === month) revenue.set(p.key, Math.max(revenue.get(p.key) ?? 0, p.acv))
      if (p.stage === 'lost' && p.closeDate?.slice(0, 7) === month) lost.set(p.key, Math.max(lost.get(p.key) ?? 0, p.acv))
    }
    if (ms >= quarter.start && ms < quarter.end) { m.quarterDemos += 1; m.quarterHours += demoHours(d) }
  }
  m.hoursThisWeek = Math.round(m.hoursThisWeek * 10) / 10
  for (const acv of pipeline.values()) m.pipelineThisWeek += acv
  for (const acv of revenue.values()) m.impactedThisMonth += acv
  for (const acv of lost.values()) m.lostThisMonth += acv
  m.quarterHours = Math.round(m.quarterHours * 10) / 10
  return m
}
