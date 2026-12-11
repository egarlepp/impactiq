// Product Fit and Revenue dashboard (v1.600.0): per product, the SE effort
// that went in, how its demos landed and the deals it was part of. A deal or
// a demo with several products counts under each of them (never split), so
// the product rows do not add up to the totals, which count each activity,
// demo and deal once. Money follows Admin → Sales Stages (stageOutcomes.ts).
import { addToAcvSplit, emptyAcvSplit, isExcludedOutcome, type AcvSplit, type StageOutcome } from './stageOutcomes.js'

/** A product needs this many assessed demos before it can be named for its gaps. */
export const PRODUCT_FIT_MIN_ASSESSED = 2

/** One submitted activity with the products it names. */
export interface ProductFitActivity {
  productIds: string[]
  hours: number
  /** Its Opportunity; `key` never leaves the server. */
  deal: { key: string; outcome: StageOutcome; acv: number } | null
}

/** One held demo with the products it showed. */
export interface ProductFitDemo {
  productIds: string[]
  /** The Technical Assessment's category from its review; null when not reviewed or not assessed. */
  assessmentCategory: string | null
  /** Competitor names flagged in its run, each once. */
  competitors: string[]
}

export interface ProductFitDeals { open: number; won: number; lost: number }

export interface ProductFitRow {
  id: string
  name: string
  hours: number
  activities: number
  demos: number
  /** Demos with a Technical Assessment, and how many of those were a fit or a gap. */
  assessed: number
  fit: number
  gap: number
  topCompetitor: { name: string; demos: number } | null
  deals: ProductFitDeals
  acv: AcvSplit
}

export interface ProductFit {
  /** False while Demos is off: the demo columns are not filled. */
  demos: boolean
  totals: { hours: number; activities: number; demosHeld: number; deals: ProductFitDeals; acv: AcvSplit }
  /** The product with the highest share of Gap demos, among those with enough assessed demos. */
  mostGaps: { name: string; gap: number; assessed: number } | null
  products: ProductFitRow[]
}

/** A whole percent of `part` in `all`; null with nothing to divide by. */
export function sharePct(part: number, all: number): number | null {
  return all === 0 ? null : Math.round((part / all) * 100)
}

interface DealAgg { outcome: StageOutcome; acv: number }

function dealTotals(deals: Map<string, DealAgg>): { deals: ProductFitDeals; acv: AcvSplit } {
  const out = { deals: { open: 0, won: 0, lost: 0 }, acv: emptyAcvSplit() }
  for (const d of deals.values()) {
    if (isExcludedOutcome(d.outcome)) continue
    if (d.outcome === 'pipeline') out.deals.open += 1
    else if (d.outcome === 'won') out.deals.won += 1
    else if (d.outcome === 'lost') out.deals.lost += 1
    addToAcvSplit(out.acv, d.outcome, d.acv)
  }
  return out
}

/** One deal is one amount: the largest ACV any of its activities carries. */
function noteDeal(deals: Map<string, DealAgg>, deal: NonNullable<ProductFitActivity['deal']>): void {
  const seen = deals.get(deal.key)
  if (!seen) deals.set(deal.key, { outcome: deal.outcome, acv: deal.acv })
  else if (deal.acv > seen.acv) seen.acv = deal.acv
}

export function summarizeProductFit(
  products: readonly { id: string; name: string }[],
  activities: readonly ProductFitActivity[],
  demos: readonly ProductFitDemo[] | null,
): ProductFit {
  interface Agg { hours: number; activities: number; deals: Map<string, DealAgg>; demos: number; assessed: number; fit: number; gap: number; competitors: Map<string, { name: string; demos: number }> }
  const aggs = new Map<string, Agg>(products.map((p) => [p.id, { hours: 0, activities: 0, deals: new Map(), demos: 0, assessed: 0, fit: 0, gap: 0, competitors: new Map() }]))
  const allDeals = new Map<string, DealAgg>()
  let hours = 0
  let activityCount = 0
  for (const a of activities) {
    const mine = [...new Set(a.productIds)].filter((id) => aggs.has(id))
    if (mine.length === 0) continue
    hours += a.hours
    activityCount += 1
    if (a.deal) noteDeal(allDeals, a.deal)
    for (const id of mine) {
      const agg = aggs.get(id)!
      agg.hours += a.hours
      agg.activities += 1
      if (a.deal) noteDeal(agg.deals, a.deal)
    }
  }
  let demosHeld = 0
  for (const d of demos ?? []) {
    const mine = [...new Set(d.productIds)].filter((id) => aggs.has(id))
    if (mine.length === 0) continue
    demosHeld += 1
    for (const id of mine) {
      const agg = aggs.get(id)!
      agg.demos += 1
      if (d.assessmentCategory) {
        agg.assessed += 1
        if (d.assessmentCategory === 'fit') agg.fit += 1
        else if (d.assessmentCategory === 'gap') agg.gap += 1
      }
      const named = new Map<string, string>()
      for (const c of d.competitors) {
        const name = c.trim()
        if (name !== '' && !named.has(name.toLowerCase())) named.set(name.toLowerCase(), name)
      }
      for (const [key, name] of named) {
        const c = agg.competitors.get(key)
        if (c) c.demos += 1
        else agg.competitors.set(key, { name, demos: 1 })
      }
    }
  }

  const rows: ProductFitRow[] = products.map((p) => {
    const agg = aggs.get(p.id)!
    const top = [...agg.competitors.values()].sort((a, b) => b.demos - a.demos || a.name.localeCompare(b.name))[0] ?? null
    return {
      id: p.id, name: p.name, hours: Math.round(agg.hours * 100) / 100, activities: agg.activities,
      demos: agg.demos, assessed: agg.assessed, fit: agg.fit, gap: agg.gap, topCompetitor: top,
      ...dealTotals(agg.deals),
    }
  }).filter((r) => r.activities > 0 || r.demos > 0)

  const gapped = rows
    .filter((r) => r.assessed >= PRODUCT_FIT_MIN_ASSESSED && r.gap > 0)
    .sort((a, b) => b.gap / b.assessed - a.gap / a.assessed || b.gap - a.gap)[0]
  return {
    demos: demos !== null,
    totals: { hours: Math.round(hours * 100) / 100, activities: activityCount, demosHeld, ...dealTotals(allDeals) },
    mostGaps: gapped ? { name: gapped.name, gap: gapped.gap, assessed: gapped.assessed } : null,
    products: rows,
  }
}
