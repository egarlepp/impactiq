// The Demos dashboard (docs/demos.md, phase 7, v1.525.0): what a leader reads
// over the demos of a team in a date window. Pure types and the roll-up,
// shared by the route (which reads the rows) and the page (which draws them).
// A demo is placed in time by when it was run, or else when it was scheduled;
// a demo with neither is not on the dashboard.
import { demoIsUpcoming, demoNeedsReview } from './demoBoard.js'
import { DEMO_DISPOSITIONS, isDemoDisposition, type DemoDisposition } from './demoReview.js'
import { ASSESSMENT_CATEGORIES, SENTIMENT_CATEGORIES, type AssessmentCategory, type SentimentCategory } from './demoReviewChoices.js'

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
  /** The review (v1.582.0): the disposition, and what the Assessment and Sentiment picks count as. */
  disposition: string | null
  assessmentCategory: string | null
  sentimentCategory: string | null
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

export type DemoDashboardDisposition = DemoDisposition | 'none'
/** 'other' is a pick written in with nothing it counts as. */
export type DemoDashboardAssessment = AssessmentCategory | 'other'
export type DemoDashboardSentiment = SentimentCategory | 'other'

export interface DemoDashboardPerson {
  userId: string
  name: string
  demos: number
  held: number
  reviewed: number
  needsReview: number
  /** Completed demos assessed a Strong Fit (or anything counted as a fit). */
  strongFit: number
  presentedMinutes: number
  /** Demos of this person with a leader's overall score, and their average. */
  scored: number
  avgLeaderScore: number | null
}

export interface DemoDashboard {
  totals: {
    demos: number
    /** Demos that took place: reviewed as Completed, or run to the end and not yet reviewed. */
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
  dispositions: { key: DemoDashboardDisposition; count: number }[]
  /** Completed demos by what their Technical Assessment and Technical Sentiment count as. */
  assessments: { key: DemoDashboardAssessment; count: number }[]
  sentiments: { key: DemoDashboardSentiment; count: number }[]
  products: { id: string; name: string; demos: number; held: number; strongFit: number }[]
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
export function demoWasHeld(d: Pick<DemoDashboardRow, 'runEndedAt' | 'disposition' | 'status'>): boolean {
  if (d.status === 'abandoned') return false
  if (isDemoDisposition(d.disposition)) return d.disposition === 'completed'
  return !!d.runEndedAt
}

const categoryOf = <C extends string>(list: readonly C[], v: string | null): C | 'other' =>
  v !== null && (list as readonly string[]).includes(v) ? (v as C) : 'other'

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
  const dispositions = new Map<DemoDashboardDisposition, number>([...DEMO_DISPOSITIONS, 'none' as const].map((k) => [k, 0]))
  const assessments = new Map<DemoDashboardAssessment, number>([...ASSESSMENT_CATEGORIES, 'other' as const].map((k) => [k, 0]))
  const sentiments = new Map<DemoDashboardSentiment, number>([...SENTIMENT_CATEGORIES, 'other' as const].map((k) => [k, 0]))
  const products = new Map<string, { id: string; name: string; demos: number; held: number; strongFit: number }>()
  const subtypes = new Map<string, { name: string | null; demos: number; held: number }>()
  const weeks = new Map<string, { weekStart: string; demos: number; held: number }>()
  const people = new Map<string, DemoDashboardPerson & { scoreSum: number }>()

  for (const d of rows) {
    const at = demoDashboardTime(d)
    if (!at || Number.isNaN(Date.parse(at))) continue
    const held = demoWasHeld(d)
    const disposition = isDemoDisposition(d.disposition) ? d.disposition : null
    const reviewed = disposition !== null
    const needsReview = demoNeedsReview(d, now)
    const completed = disposition === 'completed'
    const strongFit = completed && d.assessmentCategory === 'fit'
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
    const dKey: DemoDashboardDisposition = disposition ?? 'none'
    dispositions.set(dKey, (dispositions.get(dKey) ?? 0) + 1)
    if (completed) {
      const a = categoryOf(ASSESSMENT_CATEGORIES, d.assessmentCategory)
      assessments.set(a, (assessments.get(a) ?? 0) + 1)
      const s = categoryOf(SENTIMENT_CATEGORIES, d.sentimentCategory)
      sentiments.set(s, (sentiments.get(s) ?? 0) + 1)
    }

    for (const p of d.products) {
      const row = products.get(p.id) ?? { id: p.id, name: p.name, demos: 0, held: 0, strongFit: 0 }
      row.demos += 1
      if (held) row.held += 1
      if (strongFit) row.strongFit += 1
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
        userId: d.ownerId, name: d.ownerName, demos: 0, held: 0, reviewed: 0, needsReview: 0, strongFit: 0, presentedMinutes: 0, scored: 0, avgLeaderScore: null, scoreSum: 0,
      }
      person.demos += 1
      if (held) person.held += 1
      if (reviewed) person.reviewed += 1
      if (needsReview) person.needsReview += 1
      if (strongFit) person.strongFit += 1
      if (presented !== null) person.presentedMinutes += presented
      if (d.leaderScore !== null) { person.scored += 1; person.scoreSum += d.leaderScore }
      people.set(d.ownerId, person)
    }
  }

  const byCount = <T extends { demos: number }>(name: (x: T) => string) => (a: T, b: T) => b.demos - a.demos || name(a).localeCompare(name(b))
  return {
    totals: { ...totals, avgPresentedMinutes: avg(totals.presentedMinutes, runs), avgPlannedMinutes: avg(plannedSum, plannedN) },
    dispositions: [...dispositions.entries()].map(([key, count]) => ({ key, count })),
    assessments: [...assessments.entries()].map(([key, count]) => ({ key, count })),
    sentiments: [...sentiments.entries()].map(([key, count]) => ({ key, count })),
    products: [...products.values()].sort(byCount((p) => p.name)),
    // Demos with no Subtype go last.
    subtypes: [...subtypes.values()].sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : b.demos - a.demos || a.name.localeCompare(b.name))),
    weeks: [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    people: rows.some((r) => r.ledByCaller)
      ? [...people.values()].map(({ scoreSum, ...p }) => ({ ...p, avgLeaderScore: avg(scoreSum, p.scored, 1) })).sort(byCount((p) => p.name))
      : null,
  }
}
