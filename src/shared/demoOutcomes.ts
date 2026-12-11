// Demo Outcomes dashboard (v1.596.0): what the deals behind held demos did
// next. Pure types and the roll-up, shared by the route (which reads the rows)
// and the page (which draws them). A deal is read once, at its most recent
// held demo in the window: that demo's Technical Assessment and Next Step are
// the deal's. Money follows Admin → Sales Stages (stageOutcomes.ts): Influenced
// Pipeline is open deals, Impacted ACV is Closed Won, Closed Lost is shown on
// its own, and a Cancelled or Duplicate deal is in no figure.
import { ASSESSMENT_CATEGORIES, type AssessmentCategory } from './demoReviewChoices.js'
import { addToAcvSplit, emptyAcvSplit, isExcludedOutcome, type AcvSplit, type StageOutcome } from './stageOutcomes.js'

/** The next step's base key the evaluation follow-through reads. */
export const EVAL_REQUESTED_KEY = 'eval_requested'

/** One held demo as the route reads it. */
export interface DemoOutcomeInput {
  demoId: string
  /** When the demo was run, or else scheduled (ISO). */
  at: string
  assessmentCategory: string | null
  /** The Next Step picked in the review: a base item's key, or the label written in. */
  nextStep: { key: string | null; label: string | null } | null
  /** The demo's Opportunity as the caller may read it; null when it has none. `key` never leaves the server. */
  deal: {
    key: string
    name: string | null
    accountName: string | null
    stage: string | null
    outcome: StageOutcome
    acv: number
  } | null
}

export type DemoOutcomeAssessment = AssessmentCategory | 'other' | 'none'
type Counted = 'pipeline' | 'won' | 'lost'

export interface DemoOutcomeCounts {
  deals: number
  won: number
  lost: number
  open: number
}

export interface DemoOutcomeDeal {
  name: string | null
  accountName: string | null
  demos: number
  lastDemoAt: string
  assessment: DemoOutcomeAssessment
  nextStep: { key: string | null; label: string | null } | null
  stage: string | null
  outcome: Counted
  acv: number
}

export interface DemoOutcomes {
  totals: DemoOutcomeCounts & {
    demosHeld: number
    /** Held demos with no Opportunity behind them. */
    demosWithoutDeal: number
    /** Deals left out because their stage counts as Cancelled or Duplicate. */
    excludedDeals: number
    acv: AcvSplit
    /** Deals whose latest demo asked for an evaluation, and those with a Project logged since. */
    evalRequested: number
    evalStarted: number
  }
  /** Deals by what their latest demo's Technical Assessment counts as. */
  assessments: ({ key: DemoOutcomeAssessment } & DemoOutcomeCounts)[]
  /** Deals by their latest demo's Next Step, most deals first. */
  nextSteps: ({ key: string | null; label: string | null } & DemoOutcomeCounts)[]
  deals: DemoOutcomeDeal[]
}

const emptyCounts = (): DemoOutcomeCounts => ({ deals: 0, won: 0, lost: 0, open: 0 })

function count(c: DemoOutcomeCounts, outcome: Counted): void {
  c.deals += 1
  if (outcome === 'won') c.won += 1
  else if (outcome === 'lost') c.lost += 1
  else c.open += 1
}

export function assessmentKey(category: string | null): DemoOutcomeAssessment {
  if (category === null) return 'none'
  return (ASSESSMENT_CATEGORIES as readonly string[]).includes(category) ? (category as AssessmentCategory) : 'other'
}

/** Won deals as a share of closed ones (won + lost), 0 to 100; null with nothing closed. */
export function winRate(c: Pick<DemoOutcomeCounts, 'won' | 'lost'>): number | null {
  const closed = c.won + c.lost
  return closed === 0 ? null : Math.round((c.won / closed) * 100)
}

/**
 * Rolls held demos up by deal. `projectAt` is, per deal key, the day (yyyy-MM-dd)
 * of the latest activity on the deal that links a Project.
 */
export function summarizeDemoOutcomes(rows: readonly DemoOutcomeInput[], projectAt: ReadonlyMap<string, string> = new Map()): DemoOutcomes {
  const byDeal = new Map<string, { latest: DemoOutcomeInput; demos: number }>()
  let demosWithoutDeal = 0
  for (const r of rows) {
    if (!r.deal) { demosWithoutDeal += 1; continue }
    const cur = byDeal.get(r.deal.key)
    if (!cur) byDeal.set(r.deal.key, { latest: r, demos: 1 })
    else {
      cur.demos += 1
      if (r.at > cur.latest.at) cur.latest = r
    }
  }

  const totals = { ...emptyCounts(), demosHeld: rows.length, demosWithoutDeal, excludedDeals: 0, acv: emptyAcvSplit(), evalRequested: 0, evalStarted: 0 }
  const assessments = new Map<DemoOutcomeAssessment, DemoOutcomeCounts>([...ASSESSMENT_CATEGORIES, 'other' as const, 'none' as const].map((k) => [k, emptyCounts()]))
  const nextSteps = new Map<string, { key: string | null; label: string | null } & DemoOutcomeCounts>()
  const deals: DemoOutcomeDeal[] = []

  for (const [key, { latest, demos }] of byDeal) {
    const deal = latest.deal!
    if (isExcludedOutcome(deal.outcome)) { totals.excludedDeals += 1; continue }
    const outcome = deal.outcome as Counted
    const acv = Number.isFinite(deal.acv) ? deal.acv : 0
    count(totals, outcome)
    addToAcvSplit(totals.acv, outcome, acv)
    const assessment = assessmentKey(latest.assessmentCategory)
    count(assessments.get(assessment)!, outcome)

    const step = latest.nextStep && (latest.nextStep.key || latest.nextStep.label?.trim()) ? latest.nextStep : null
    const stepKey = step === null ? '' : step.key ? `k:${step.key}` : `l:${step.label!.trim().toLowerCase()}`
    let bucket = nextSteps.get(stepKey)
    if (!bucket) { bucket = { key: step?.key ?? null, label: step ? (step.key ? null : step.label!.trim()) : null, ...emptyCounts() }; nextSteps.set(stepKey, bucket) }
    count(bucket, outcome)

    if (step?.key === EVAL_REQUESTED_KEY) {
      totals.evalRequested += 1
      const day = projectAt.get(key)
      if (day && day >= latest.at.slice(0, 10)) totals.evalStarted += 1
    }
    deals.push({ name: deal.name, accountName: deal.accountName, demos, lastDemoAt: latest.at, assessment, nextStep: step, stage: deal.stage, outcome, acv })
  }

  return {
    totals,
    // "No assessment" and "Other" are listed only when a deal falls in them.
    assessments: [...assessments].map(([k, c]) => ({ key: k, ...c })).filter((a) => a.deals > 0 || (a.key !== 'other' && a.key !== 'none')),
    nextSteps: [...nextSteps.values()].sort((a, b) => b.deals - a.deals),
    deals: deals.sort((a, b) => b.acv - a.acv),
  }
}
