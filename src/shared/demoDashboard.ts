// The Demos dashboard (docs/demos.md, phase 7, v1.525.0): what a leader reads
// over the demos of a team in a date window. Pure types and the roll-up,
// shared by the route (which reads the rows) and the page (which draws them).
// A demo is placed in time by when it was run, or else when it was scheduled;
// a demo with neither is not on the dashboard.
import { demoIsUpcoming, demoNeedsReview } from './demoBoard.js'
import { DEMO_OUTCOME_KEYS, isDemoOutcomeKey, type DemoOutcomeKey } from './demoReview.js'

/** One demo as the route reads it. */
export interface DemoDashboardRow {
  id: string
  ownerId: string
  ownerName: string
  status: 'planned' | 'in_progress' | 'completed' | 'abandoned'
  scheduledStart: string | null
  meetingMinutes: number | null
  runStartedAt: string | null
  runEndedAt: string | null
  runPausedSeconds: number
  /** After an automatic end, the seconds counted as presented (v1.565.0); null otherwise. */
  runPresentedSeconds?: number | null
  outcome: string | null
  reviewedAt: string | null
  subtypeName: string | null
  /** True when the plan was started from a Demo Template. */
  fromTemplate: boolean
  products: { id: string; name: string }[]
  /** The leader's overall score (1 to 5); null when none, or when the caller may not read it. */
  leaderScore: number | null
  /** True when the caller leads this demo's team, so it may be listed by person. */
  ledByCaller: boolean
}

export type DemoDashboardOutcome = DemoOutcomeKey | 'none'

export interface DemoDashboardPerson {
  userId: string
  name: string
  demos: number
  held: number
  reviewed: number
  needsReview: number
  landedWell: number
  presentedMinutes: number
  /** Demos of this person with a leader's overall score, and their average. */
  scored: number
  avgLeaderScore: number | null
}

export interface DemoDashboard {
  totals: {
    demos: number
    /** Demos that took place: run to the end, or given an outcome other than no-show or rescheduled. */
    held: number
    upcoming: number
    needsReview: number
    reviewed: number
    fromTemplate: number
    /** Minutes presented, from the runs that were started and ended (pauses left out). */
    presentedMinutes: number
    avgPresentedMinutes: number | null
    /** The average meeting length of the demos that were run, to compare with the line above. */
    avgPlannedMinutes: number | null
  }
  outcomes: { key: DemoDashboardOutcome; count: number }[]
  products: { id: string; name: string; demos: number; held: number; landedWell: number }[]
  subtypes: { name: string | null; demos: number; held: number }[]
  /** One entry per week (Monday, yyyy-MM-dd, UTC) with a demo in it, oldest first. */
  weeks: { weekStart: string; demos: number; held: number }[]
  /** Per person, for the teams the caller leads; null when the caller leads none of the teams in view. */
  people: DemoDashboardPerson[] | null
}

/** When a demo counts on the dashboard: its run's start, or else its scheduled time. */
export function demoDashboardTime(d: Pick<DemoDashboardRow, 'runStartedAt' | 'scheduledStart'>): string | null {
  return d.runStartedAt ?? d.scheduledStart
}

/** Whether the demo took place. */
export function demoWasHeld(d: Pick<DemoDashboardRow, 'runEndedAt' | 'outcome' | 'status'>): boolean {
  if (d.outcome === 'no_show' || d.outcome === 'rescheduled' || d.status === 'abandoned') return false
  return !!d.runEndedAt || isDemoOutcomeKey(d.outcome)
}

/** Minutes presented in a finished run, pauses left out; null when the demo has no finished run. */
export function demoPresentedMinutes(d: Pick<DemoDashboardRow, 'runStartedAt' | 'runEndedAt' | 'runPausedSeconds' | 'runPresentedSeconds'>): number | null {
  if (!d.runStartedAt || !d.runEndedAt) return null
  // An automatic end counts at most the meeting's length (v1.565.0).
  if (d.runPresentedSeconds != null) return Math.max(0, Math.round(d.runPresentedSeconds / 60))
  const seconds = (Date.parse(d.runEndedAt) - Date.parse(d.runStartedAt)) / 1000 - Math.max(0, d.runPausedSeconds)
  return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds / 60)) : null
}

/** The Monday (UTC) of the week a time falls in, as yyyy-MM-dd. */
export function demoWeekStart(iso: string): string {
  const d = new Date(iso)
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)))
  return monday.toISOString().slice(0, 10)
}

const avg = (sum: number, n: number, digits = 0): number | null => (n === 0 ? null : Math.round((sum / n) * 10 ** digits) / 10 ** digits)

export function summarizeDemoDashboard(rows: readonly DemoDashboardRow[], now: Date = new Date()): DemoDashboard {
  const totals = { demos: 0, held: 0, upcoming: 0, needsReview: 0, reviewed: 0, fromTemplate: 0, presentedMinutes: 0 }
  let runs = 0
  let plannedSum = 0
  let plannedN = 0
  const outcomes = new Map<DemoDashboardOutcome, number>([...DEMO_OUTCOME_KEYS, 'none' as const].map((k) => [k, 0]))
  const products = new Map<string, { id: string; name: string; demos: number; held: number; landedWell: number }>()
  const subtypes = new Map<string, { name: string | null; demos: number; held: number }>()
  const weeks = new Map<string, { weekStart: string; demos: number; held: number }>()
  const people = new Map<string, DemoDashboardPerson & { scoreSum: number }>()

  for (const d of rows) {
    const at = demoDashboardTime(d)
    if (!at || Number.isNaN(Date.parse(at))) continue
    const held = demoWasHeld(d)
    const reviewed = isDemoOutcomeKey(d.outcome)
    const needsReview = demoNeedsReview(d, now)
    const landedWell = d.outcome === 'landed_well'
    const presented = demoPresentedMinutes(d)

    totals.demos += 1
    if (held) totals.held += 1
    if (reviewed) totals.reviewed += 1
    if (needsReview) totals.needsReview += 1
    else if (demoIsUpcoming(d, now)) totals.upcoming += 1
    if (d.fromTemplate) totals.fromTemplate += 1
    if (presented !== null) {
      totals.presentedMinutes += presented
      runs += 1
      if (d.meetingMinutes) { plannedSum += d.meetingMinutes; plannedN += 1 }
    }
    const outcome: DemoDashboardOutcome = isDemoOutcomeKey(d.outcome) ? d.outcome : 'none'
    outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1)

    for (const p of d.products) {
      const row = products.get(p.id) ?? { id: p.id, name: p.name, demos: 0, held: 0, landedWell: 0 }
      row.demos += 1
      if (held) row.held += 1
      if (landedWell) row.landedWell += 1
      products.set(p.id, row)
    }
    const subtypeKey = d.subtypeName?.trim() ?? ''
    const subtype = subtypes.get(subtypeKey) ?? { name: subtypeKey || null, demos: 0, held: 0 }
    subtype.demos += 1
    if (held) subtype.held += 1
    subtypes.set(subtypeKey, subtype)

    const weekStart = demoWeekStart(at)
    const week = weeks.get(weekStart) ?? { weekStart, demos: 0, held: 0 }
    week.demos += 1
    if (held) week.held += 1
    weeks.set(weekStart, week)

    if (d.ledByCaller) {
      const person = people.get(d.ownerId) ?? {
        userId: d.ownerId, name: d.ownerName, demos: 0, held: 0, reviewed: 0, needsReview: 0, landedWell: 0, presentedMinutes: 0, scored: 0, avgLeaderScore: null, scoreSum: 0,
      }
      person.demos += 1
      if (held) person.held += 1
      if (reviewed) person.reviewed += 1
      if (needsReview) person.needsReview += 1
      if (landedWell) person.landedWell += 1
      if (presented !== null) person.presentedMinutes += presented
      if (d.leaderScore !== null) { person.scored += 1; person.scoreSum += d.leaderScore }
      people.set(d.ownerId, person)
    }
  }

  const byCount = <T extends { demos: number }>(name: (x: T) => string) => (a: T, b: T) => b.demos - a.demos || name(a).localeCompare(name(b))
  return {
    totals: { ...totals, avgPresentedMinutes: avg(totals.presentedMinutes, runs), avgPlannedMinutes: avg(plannedSum, plannedN) },
    outcomes: [...outcomes.entries()].map(([key, count]) => ({ key, count })),
    products: [...products.values()].sort(byCount((p) => p.name)),
    // Demos with no Subtype go last.
    subtypes: [...subtypes.values()].sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : b.demos - a.demos || a.name.localeCompare(b.name))),
    weeks: [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    people: rows.some((r) => r.ledByCaller)
      ? [...people.values()].map(({ scoreSum, ...p }) => ({ ...p, avgLeaderScore: avg(scoreSum, p.scored, 1) })).sort(byCount((p) => p.name))
      : null,
  }
}
