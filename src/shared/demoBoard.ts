// How the Demos page arranges demos (v1.495.0): the list's groups, the metric
// cards and the leaders' board. Everything is worked out from the demos the
// page already has, in the reader's own timezone.
import { demoPhase, type DemoSummary } from './demoRecord.js'

type Timed = Pick<DemoSummary, 'status' | 'scheduledStart' | 'meetingMinutes'>

const startMs = (d: Pick<DemoSummary, 'scheduledStart'>): number | null => {
  if (!d.scheduledStart) return null
  const ms = Date.parse(d.scheduledStart)
  return Number.isNaN(ms) ? null : ms
}

const isClosed = (d: Pick<DemoSummary, 'status'>): boolean => d.status === 'completed' || d.status === 'abandoned'

/** A demo whose meeting has ended and that has no outcome yet. */
export function demoNeedsReview(d: Timed, now: Date = new Date()): boolean {
  return !isClosed(d) && demoPhase(d.scheduledStart, d.meetingMinutes, now) === 'review'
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

/** Soonest first for what is still to come, newest first for what has passed; demos with no time last. */
function byTime<T extends Pick<DemoSummary, 'scheduledStart'>>(list: T[], direction: 'asc' | 'desc'): T[] {
  return [...list].sort((a, b) => {
    const x = startMs(a), y = startMs(b)
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return direction === 'asc' ? x - y : y - x
  })
}

export type DemoDateGroup = 'today' | 'week' | 'all'

/** Today, the rest of this week, and everything else (other weeks and demos with no time). */
export function groupDemosByDate<T extends Pick<DemoSummary, 'scheduledStart'>>(demos: readonly T[], now: Date = new Date()): Record<DemoDateGroup, T[]> {
  const today = dayStart(now)
  const week = weekBounds(now)
  const out: Record<DemoDateGroup, T[]> = { today: [], week: [], all: [] }
  for (const d of demos) {
    const ms = startMs(d)
    if (ms !== null && ms >= today && ms < today + DAY_MS) out.today.push(d)
    else if (ms !== null && ms >= week.start && ms < week.end) out.week.push(d)
    else out.all.push(d)
  }
  return { today: byTime(out.today, 'asc'), week: byTime(out.week, 'asc'), all: byTime(out.all, 'desc') }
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
  /** Demos given an outcome today. */
  completedToday: number
  /** Hours of demos whose meeting falls in this week (Monday to Sunday). */
  hoursThisWeek: number
  /** Demos whose meeting falls in this quarter of the app's fiscal calendar, and their hours. */
  quarterDemos: number
  quarterHours: number
}

type Measured = Timed & Pick<DemoSummary, 'reviewedAt' | 'effortHours'>

/** A demo's hours: the linked activity's logged effort when there is one, otherwise the meeting length. */
export function demoHours(d: Pick<DemoSummary, 'effortHours' | 'meetingMinutes'>): number {
  return d.effortHours ?? (d.meetingMinutes ?? 0) / 60
}

export function demoMetrics(demos: readonly Measured[], now: Date = new Date(), fiscal?: DemoQuarterConfig): DemoMetrics {
  const today = dayStart(now)
  const week = weekBounds(now)
  const quarter = quarterBounds(now, fiscal)
  const m: DemoMetrics = { upcoming: 0, minutesToNext: null, needsReview: 0, completedToday: 0, hoursThisWeek: 0, quarterDemos: 0, quarterHours: 0 }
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
    if (ms >= quarter.start && ms < quarter.end) { m.quarterDemos += 1; m.quarterHours += demoHours(d) }
  }
  m.hoursThisWeek = Math.round(m.hoursThisWeek * 10) / 10
  m.quarterHours = Math.round(m.quarterHours * 10) / 10
  return m
}
