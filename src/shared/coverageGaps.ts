// Pipeline Coverage Gaps dashboard (v1.601.0): the open deals nobody on the
// team has logged an activity on, the ones that went quiet, and how long a
// new deal waits for its first SE activity. A gap is open now or it is not,
// so there is no date range. "Covered" here means a submitted ImpactIQ
// activity on the deal; Attach Rate also counts the CRM's own fields.
import { daysBetween } from './demoFollowThrough.js'

/** A deal with no SE activity for this many days has gone quiet. */
export const COVERAGE_QUIET_DAYS = 30
/** A gap whose close date is within this many days (or already past) is closing soon. */
export const COVERAGE_CLOSING_DAYS = 30
/** The deal table sends at most this many rows, largest amounts first. */
export const COVERAGE_MAX_ROWS = 200

/** One open deal from the pipeline snapshot. Days are yyyy-MM-dd. */
export interface CoverageDeal {
  name: string
  owner: string | null
  stage: string | null
  closeDate: string | null
  createdDate: string | null
  acv: number
  /** First and latest submitted activity on it; null when there is none. */
  firstTouch: string | null
  lastTouch: string | null
}

export type CoverageGapStatus = 'uncovered' | 'quiet'
export type CoverageScope = 'aligned' | 'all'

export interface CoverageGapRow {
  name: string
  owner: string | null
  stage: string | null
  closeDate: string | null
  acv: number
  status: CoverageGapStatus
  daysSinceTouch: number | null
  /** Negative once the close date has passed. */
  daysToClose: number | null
  ageDays: number | null
}

export interface CoverageCount { deals: number; acv: number }

export interface CoverageStageRow {
  /** Null for deals with no stage in the snapshot. */
  stage: string | null
  deals: number
  acv: number
  uncovered: number
  uncoveredAcv: number
  quiet: number
}

/** How long open deals waited for their first SE activity, counted from the day the deal was created. */
export interface CoverageFirstTouch {
  medianDays: number | null
  week: number
  month: number
  quarter: number
  later: number
  never: number
}

export interface CoverageGaps {
  /** `aligned`: deals owned by the reps the team covers (Sales Team Alignment); `all`: every open deal. */
  scope: CoverageScope
  /** When the pipeline snapshot was last refreshed. */
  asOf: string | null
  open: CoverageCount
  uncovered: CoverageCount
  quiet: CoverageCount
  closingSoon: CoverageCount
  firstTouch: CoverageFirstTouch
  stages: CoverageStageRow[]
  rows: CoverageGapRow[]
  /** Gap deals left out of `rows`. */
  more: number
}

export function coverageStatus(deal: Pick<CoverageDeal, 'lastTouch'>, today: string): CoverageGapStatus | 'covered' {
  if (!deal.lastTouch) return 'uncovered'
  return daysBetween(deal.lastTouch, today) >= COVERAGE_QUIET_DAYS ? 'quiet' : 'covered'
}

function median(sorted: readonly number[]): number | null {
  if (sorted.length === 0) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

const add = (c: CoverageCount, acv: number): void => { c.deals += 1; c.acv += acv }
const round = (c: CoverageCount): CoverageCount => ({ deals: c.deals, acv: Math.round(c.acv) })

export function summarizeCoverageGaps(
  deals: readonly CoverageDeal[],
  today: string,
  meta: { scope: CoverageScope; asOf: string | null },
): CoverageGaps {
  const open: CoverageCount = { deals: 0, acv: 0 }
  const uncovered: CoverageCount = { deals: 0, acv: 0 }
  const quiet: CoverageCount = { deals: 0, acv: 0 }
  const closingSoon: CoverageCount = { deals: 0, acv: 0 }
  const firstTouch: CoverageFirstTouch = { medianDays: null, week: 0, month: 0, quarter: 0, later: 0, never: 0 }
  const waits: number[] = []
  const stages = new Map<string, CoverageStageRow>()
  const gaps: CoverageGapRow[] = []

  for (const d of deals) {
    const acv = Number.isFinite(d.acv) && d.acv > 0 ? d.acv : 0
    const status = coverageStatus(d, today)
    add(open, acv)

    const stageName = d.stage?.trim() || null
    const stageKey = stageName?.toLowerCase() ?? ''
    let stage = stages.get(stageKey)
    if (!stage) { stage = { stage: stageName, deals: 0, acv: 0, uncovered: 0, uncoveredAcv: 0, quiet: 0 }; stages.set(stageKey, stage) }
    stage.deals += 1
    stage.acv += acv

    if (!d.firstTouch) firstTouch.never += 1
    else if (d.createdDate) {
      // An activity logged before the deal existed (a relinked one) waited no time.
      const wait = Math.max(0, daysBetween(d.createdDate, d.firstTouch))
      waits.push(wait)
      if (wait <= 7) firstTouch.week += 1
      else if (wait <= 30) firstTouch.month += 1
      else if (wait <= 90) firstTouch.quarter += 1
      else firstTouch.later += 1
    }

    if (status === 'covered') continue
    const daysToClose = d.closeDate ? daysBetween(today, d.closeDate) : null
    if (status === 'uncovered') { add(uncovered, acv); stage.uncovered += 1; stage.uncoveredAcv += acv }
    else { add(quiet, acv); stage.quiet += 1 }
    if (daysToClose !== null && daysToClose <= COVERAGE_CLOSING_DAYS) add(closingSoon, acv)
    gaps.push({
      name: d.name, owner: d.owner, stage: stageName, closeDate: d.closeDate, acv: Math.round(acv), status,
      daysSinceTouch: d.lastTouch ? Math.max(0, daysBetween(d.lastTouch, today)) : null,
      daysToClose,
      ageDays: d.createdDate ? Math.max(0, daysBetween(d.createdDate, today)) : null,
    })
  }

  firstTouch.medianDays = median(waits.sort((a, b) => a - b))
  gaps.sort((a, b) => b.acv - a.acv || a.name.localeCompare(b.name))
  return {
    scope: meta.scope,
    asOf: meta.asOf,
    open: round(open), uncovered: round(uncovered), quiet: round(quiet), closingSoon: round(closingSoon),
    firstTouch,
    stages: [...stages.values()]
      .map((s) => ({ ...s, acv: Math.round(s.acv), uncoveredAcv: Math.round(s.uncoveredAcv) }))
      .sort((a, b) => b.uncoveredAcv - a.uncoveredAcv || b.acv - a.acv || (a.stage ?? '').localeCompare(b.stage ?? '')),
    rows: gaps.slice(0, COVERAGE_MAX_ROWS),
    more: Math.max(0, gaps.length - COVERAGE_MAX_ROWS),
  }
}
