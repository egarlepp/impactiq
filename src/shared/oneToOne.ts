import { COVERAGE_QUIET_DAYS } from './coverageGaps.js'
import { summarizeFollowThrough, type FollowThroughItem } from './demoFollowThrough.js'
import type { OneToOnePrep } from './skillGaps.js'

// 1:1 Prep page (v1.628.0, Dashboard, Manager): what a leader wants in front of
// them before a 1:1, for one person: workload, open deals, demos and skills,
// with a short list of what to raise first. That list follows the fixed rules
// in this file: no AI call, no score, no comparison with a teammate, no cost.

/** Role Management key of the page. */
export const ONE_TO_ONE_DASHBOARD_KEY = 'dashboard.oneToOne'
/** The server sends this many weeks (this one included); the page shows the newest 4 to 26 of them. */
export const ONE_TO_ONE_PAGE_WEEKS = 26
export const ONE_TO_ONE_RANGES = [4, 8, 12, 26] as const
export const ONE_TO_ONE_DEFAULT_RANGE = 8
/** Time off is listed this far ahead. */
export const TIME_OFF_AHEAD_DAYS = 60

/** Over target means more than a tenth over it, three full weeks running. */
const OVER_TARGET_RATIO = 1.1
const LOW_HOURS_RATIO = 0.5
const STREAK_WEEKS = 3
/** Points to raise, before the one thing to praise. */
const MAX_POINTS = 4

export interface OneToOneWeek {
  /** Monday, yyyy-MM-dd. */
  week: string
  hours: number
  /** The weekly target less time off and holidays that week. */
  target: number
}

export interface OneToOneTypeHours {
  week: string
  name: string
  color: string | null
  icon: string | null
  hours: number
}

export interface OneToOneDeal {
  name: string
  account: string | null
  stage: string | null
  /** This person's submitted hours over ONE_TO_ONE_PAGE_WEEKS. */
  hours: number
  /** This person's latest submitted activity on it (ISO). */
  lastActivity: string
  /** Days since anyone on the team last logged on it; null unless it has gone quiet. */
  quietDays: number | null
}

export interface OneToOneDemos {
  /** Follow-ups not done and demos waiting for their review. */
  items: FollowThroughItem[]
  followUps: { total: number; done: number }
  next: { demoId: string; title: string; at: string } | null
}

export interface OneToOnePageData {
  person: { id: string; name: string }
  /** Oldest first; the last one is the current week. */
  weeks: OneToOneWeek[]
  types: OneToOneTypeHours[]
  /** Days off from today on, yyyy-MM-dd. */
  timeOff: string[]
  deals: OneToOneDeal[]
  /** Null while Demos is off. */
  demos: OneToOneDemos | null
  /** Null when the reader may not see this person's scores; `prep` is null when nothing is scored. */
  skills: { prep: OneToOnePrep | null } | null
}

export interface OneToOnePerson { id: string; name: string }

const round1 = (n: number): number => Math.round(n * 10) / 10

/** Days a deal has been quiet, or null while it is not (COVERAGE_QUIET_DAYS, as on Pipeline Coverage Gaps). */
export function quietDaysOf(lastTouch: Date, now: Date): number | null {
  const days = Math.floor((now.getTime() - lastTouch.getTime()) / 86_400_000)
  return days >= COVERAGE_QUIET_DAYS ? days : null
}

/** Hours per activity type over the weeks given, most first. */
export function mixOver(types: readonly OneToOneTypeHours[], weeks: readonly OneToOneWeek[]): Omit<OneToOneTypeHours, 'week'>[] {
  const from = weeks[0]?.week ?? ''
  const byName = new Map<string, Omit<OneToOneTypeHours, 'week'>>()
  for (const { week, ...row } of types) {
    if (week < from) continue
    const cur = byName.get(row.name)
    if (cur) cur.hours += row.hours
    else byName.set(row.name, { ...row })
  }
  return [...byName.values()].map((r) => ({ ...r, hours: round1(r.hours) })).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name))
}

/** Days off joined into spans; a weekend between two of them doesn't split a span. */
export function timeOffSpans(days: readonly string[]): { from: string; to: string }[] {
  const spans: { from: string; to: string }[] = []
  for (const day of [...new Set(days)].sort()) {
    const last = spans[spans.length - 1]
    if (last && joins(last.to, day)) last.to = day
    else spans.push({ from: day, to: day })
  }
  return spans
}

function joins(a: string, b: string): boolean {
  const next = new Date(`${a}T00:00:00Z`)
  do next.setUTCDate(next.getUTCDate() + 1)
  while (next.getUTCDay() === 0 || next.getUTCDay() === 6)
  return b <= next.toISOString().slice(0, 10)
}

/** The bar's amber and the over-target point go by the same line. */
export const isOverTarget = (w: OneToOneWeek): boolean => w.hours > w.target * OVER_TARGET_RATIO

/** How many full weeks in a row, up to last week, `hit` holds. A week wholly off neither counts nor breaks it. */
function streak(weeks: readonly OneToOneWeek[], hit: (w: OneToOneWeek) => boolean): number {
  let n = 0
  for (const w of weeks.slice(0, -1).reverse()) {
    if (w.target <= 0) continue
    if (!hit(w)) break
    n += 1
  }
  return n
}

export type OneToOneArea = 'workload' | 'deals' | 'demos' | 'skills'

export type OneToOnePoint =
  | { kind: 'overdue_follow_ups'; area: 'demos'; count: number; days: number }
  | { kind: 'over_target'; area: 'workload'; count: number; hours: number; target: number }
  | { kind: 'quiet_deal'; area: 'deals'; name: string; hours: number; count: number; more: number }
  | { kind: 'needs_review'; area: 'demos'; count: number }
  | { kind: 'work_on'; area: 'skills'; name: string }
  | { kind: 'low_hours'; area: 'workload'; count: number }
  | { kind: 'praise_skill'; area: 'skills'; name: string; improving: boolean }
  | { kind: 'praise_follow_ups'; area: 'demos'; count: number }

export interface OneToOneStart {
  raise: OneToOnePoint[]
  praise: OneToOnePoint | null
}

/** What to raise first, at most four points, and one thing to praise when there is one. `today` is the reader's own day. */
export function startHere(d: Pick<OneToOnePageData, 'weeks' | 'deals' | 'demos' | 'skills'>, today: string): OneToOneStart {
  const raise: OneToOnePoint[] = []
  const totals = summarizeFollowThrough(d.demos?.items ?? [], today)
  if (totals.overdue > 0) raise.push({ kind: 'overdue_follow_ups', area: 'demos', count: totals.overdue, days: totals.oldestOverdueDays })

  const over = streak(d.weeks, isOverTarget)
  const last = d.weeks.slice(0, -1).reverse().find((w) => w.target > 0)
  if (over >= STREAK_WEEKS && last) raise.push({ kind: 'over_target', area: 'workload', count: over, hours: last.hours, target: last.target })

  const quiet = d.deals.filter((x) => x.quietDays !== null).sort((a, b) => b.hours - a.hours)
  if (quiet[0]) raise.push({ kind: 'quiet_deal', area: 'deals', name: quiet[0].name, hours: quiet[0].hours, count: quiet[0].quietDays!, more: quiet.length - 1 })

  if (totals.needsReview > 0) raise.push({ kind: 'needs_review', area: 'demos', count: totals.needsReview })

  const prep = d.skills?.prep
  if (prep?.workOn[0]) raise.push({ kind: 'work_on', area: 'skills', name: prep.workOn[0].name })

  const low = streak(d.weeks, (w) => w.hours < w.target * LOW_HOURS_RATIO)
  // Weeks before the first logged one are not a low streak: the person may be new.
  if (low >= STREAK_WEEKS && d.weeks.some((w) => w.hours > 0)) raise.push({ kind: 'low_hours', area: 'workload', count: low })

  const good = prep?.praise[0]
  const done = d.demos?.followUps.done ?? 0
  const praise: OneToOnePoint | null = good
    ? { kind: 'praise_skill', area: 'skills', name: good.name, improving: good.improving }
    : done > 0 && totals.openFollowUps === 0 ? { kind: 'praise_follow_ups', area: 'demos', count: done } : null
  return { raise: raise.slice(0, MAX_POINTS), praise }
}
