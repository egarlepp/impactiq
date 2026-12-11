// SE Engagement and Win Rate dashboard (v1.602.0): closed deals split by
// whether the team logged activity on them before they closed. Won is
// Impacted ACV and Lost is shown beside it, never netted; Cancelled and
// Duplicate deals are not in it at all (Admin → Sales Stages). The split
// describes what happened, not why: SEs are put on the deals that are larger
// or further along, so the gap between the two rates is not the effect of SE
// time. Team level only: no deal, rep or person is named.
import type { CoverageScope } from './coverageGaps.js'

/** A group needs this many closed deals before its win rate is put on a card. */
export const WIN_RATE_MIN_DEALS = 5

/** SE hours on a deal before it closed, by upper bound (hours); the last has none. */
export const SE_HOUR_BUCKETS = [
  { key: 'none', max: 0 },
  { key: 'light', max: 5 },
  { key: 'medium', max: 20 },
  { key: 'heavy', max: 50 },
  { key: 'deep', max: null },
] as const
export type SeHourBucketKey = (typeof SE_HOUR_BUCKETS)[number]['key']

/** One closed deal. */
export interface WinRateDeal {
  outcome: 'won' | 'lost'
  acv: number
  /** Hours and count of submitted activities on it, dated on or before its close date. */
  hours: number
  activities: number
  /** The fiscal quarter it closed in, and a number that sorts quarters. */
  period: string
  periodOrder: number
}

export interface WinRateGroup {
  deals: number
  won: number
  lost: number
  wonAcv: number
  lostAcv: number
  /** SE hours on the won and on the lost deals. */
  wonHours: number
  lostHours: number
}

export interface SeWinRate {
  scope: CoverageScope
  withSe: WinRateGroup
  withoutSe: WinRateGroup
  buckets: { key: SeHourBucketKey; group: WinRateGroup }[]
  /** Oldest quarter first. */
  periods: { label: string; withSe: WinRateGroup; withoutSe: WinRateGroup }[]
}

export function emptyWinRateGroup(): WinRateGroup {
  return { deals: 0, won: 0, lost: 0, wonAcv: 0, lostAcv: 0, wonHours: 0, lostHours: 0 }
}

/** Whole percent of closed deals that were won; null with no deals. */
export function winRatePct(g: Pick<WinRateGroup, 'deals' | 'won'>): number | null {
  return g.deals === 0 ? null : Math.round((g.won / g.deals) * 100)
}

/** Whole percent of closed amount that was won; null with no amount. */
export function wonAcvPct(g: Pick<WinRateGroup, 'wonAcv' | 'lostAcv'>): number | null {
  const all = g.wonAcv + g.lostAcv
  return all <= 0 ? null : Math.round((g.wonAcv / all) * 100)
}

export function seHourBucket(hours: number, activities: number): SeHourBucketKey {
  if (activities <= 0) return 'none'
  for (const b of SE_HOUR_BUCKETS) if (b.key !== 'none' && b.max !== null && hours <= b.max) return b.key
  return 'deep'
}

function note(g: WinRateGroup, d: WinRateDeal, acv: number, hours: number): void {
  g.deals += 1
  if (d.outcome === 'won') { g.won += 1; g.wonAcv += acv; g.wonHours += hours }
  else { g.lost += 1; g.lostAcv += acv; g.lostHours += hours }
}

const rounded = (g: WinRateGroup): WinRateGroup => ({
  ...g, wonAcv: Math.round(g.wonAcv), lostAcv: Math.round(g.lostAcv),
  wonHours: Math.round(g.wonHours * 10) / 10, lostHours: Math.round(g.lostHours * 10) / 10,
})

export function summarizeSeWinRate(deals: readonly WinRateDeal[], scope: CoverageScope): SeWinRate {
  const withSe = emptyWinRateGroup()
  const withoutSe = emptyWinRateGroup()
  const buckets = new Map<SeHourBucketKey, WinRateGroup>(SE_HOUR_BUCKETS.map((b) => [b.key, emptyWinRateGroup()]))
  const periods = new Map<string, { label: string; order: number; withSe: WinRateGroup; withoutSe: WinRateGroup }>()
  for (const d of deals) {
    const acv = Number.isFinite(d.acv) && d.acv > 0 ? d.acv : 0
    const engaged = d.activities > 0
    const hours = engaged && Number.isFinite(d.hours) && d.hours > 0 ? d.hours : 0
    note(engaged ? withSe : withoutSe, d, acv, hours)
    note(buckets.get(seHourBucket(hours, d.activities))!, d, acv, hours)
    let p = periods.get(d.period)
    if (!p) { p = { label: d.period, order: d.periodOrder, withSe: emptyWinRateGroup(), withoutSe: emptyWinRateGroup() }; periods.set(d.period, p) }
    note(engaged ? p.withSe : p.withoutSe, d, acv, hours)
  }
  return {
    scope,
    withSe: rounded(withSe),
    withoutSe: rounded(withoutSe),
    buckets: SE_HOUR_BUCKETS.map((b) => ({ key: b.key, group: rounded(buckets.get(b.key)!) })),
    periods: [...periods.values()].sort((a, b) => a.order - b.order).map((p) => ({ label: p.label, withSe: rounded(p.withSe), withoutSe: rounded(p.withoutSe) })),
  }
}
