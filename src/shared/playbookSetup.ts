/**
 * Playbooks → Setup Guide and the Demo Readiness table on Products (v1.591.0).
 *
 * What a team has to write in Playbooks before a demo can be planned and run, worked out from counts of
 * approved content across the whole install (GET /api/playbooks/setup). Nothing here is stored: the guide
 * is read fresh on every visit, so it can't drift from the content itself.
 *
 * Two things are required inside Playbooks: a product that is published, active and on at least one team
 * (Plan a Demo offers no other), and approved Use Case steps for it (its own or ones kept for All
 * products), without which a demo has an empty plan, run sheet and presenter view. Two Admin settings gate
 * the flow too: the Demos switch and an activity type marked as a demo type.
 */

/** Content counted per product: the product's own, and separately what is kept for All products. */
export const SETUP_CONTENT_KEYS = [
  'useCases', 'steps', 'discovery', 'pains', 'outcomes', 'valueStatements', 'stories', 'openQuestions',
  'objections', 'competitors', 'rescue',
] as const
export type SetupContentKey = (typeof SETUP_CONTENT_KEYS)[number]
export type SetupContentCounts = Record<SetupContentKey, number>

export function emptyContentCounts(): SetupContentCounts {
  return Object.fromEntries(SETUP_CONTENT_KEYS.map((k) => [k, 0])) as SetupContentCounts
}

export interface SetupProduct {
  id: string
  name: string
  icon: string | null
  iconColor: string | null
  demoStatus: 'draft' | 'published' | 'retired'
  /** Teams the product is on; Plan a Demo offers a product only to its teams. */
  teamCount: number
  /** Approved content written for this product alone. */
  own: SetupContentCounts
}

export interface PlaybookSetupStatus {
  demosEnabled: boolean
  /** Active activity types marked as a demo type, on any team. */
  demoTypeCount: number
  /** Active, not retired products, A to Z. */
  products: SetupProduct[]
  /** Approved content kept for All products. */
  shared: SetupContentCounts
  /** Approved rows in the whole install, each counted once. */
  totals: SetupContentCounts
  personas: number
  /** v1.638.0: approved Before You Share steps. */
  prepSteps: number
  docSources: number
  /** Approved After The Demo items by list. Assessment and Sentiment are required for a Completed review. */
  reviewChoices: { assessment: number; sentiment: number; nextStep: number; followUp: number }
}

/** A product's content as a demo of it sees it: its own plus what is kept for All products. */
export function productContent(p: SetupProduct, shared: SetupContentCounts): SetupContentCounts {
  return Object.fromEntries(SETUP_CONTENT_KEYS.map((k) => [k, p.own[k] + shared[k]])) as SetupContentCounts
}

export interface ProductReadiness {
  published: boolean
  onTeam: boolean
  hasSteps: boolean
  /** Plan a Demo offers it and its demo has steps to run. */
  ready: boolean
}

export function productReadiness(p: SetupProduct, shared: SetupContentCounts): ProductReadiness {
  const published = p.demoStatus === 'published'
  const onTeam = p.teamCount > 0
  const hasSteps = p.own.steps + shared.steps > 0
  return { published, onTeam, hasSteps, ready: published && onTeam && hasSteps }
}

/**
 * The product the guide opens on: the first one that isn't demo ready, while no product is ready yet, so a
 * first-time author is walked through one product. Null once any product is ready (the guide then opens on
 * the whole install) or when there are no products.
 */
export function walkthroughProductId(status: Pick<PlaybookSetupStatus, 'products' | 'shared'>): string | null {
  if (status.products.length === 0) return null
  if (status.products.some((p) => productReadiness(p, status.shared).ready)) return null
  const published = status.products.find((p) => p.demoStatus === 'published')
  return (published ?? status.products[0]!).id
}

export const SETUP_TIERS = ['admin', 'required', 'recommended', 'optional', 'starter'] as const
export type SetupTier = (typeof SETUP_TIERS)[number]

export const SETUP_STEP_KEYS = [
  'demos_on', 'demo_type',
  'products', 'use_cases',
  'pains', 'discovery', 'rescue',
  'value_statements', 'stories', 'objections', 'competitors', 'doc_sources',
  'personas', 'outcomes', 'open_questions', 'prep_steps', 'what_came_of_it', 'follow_ups',
] as const
export type SetupStepKey = (typeof SETUP_STEP_KEYS)[number]

/**
 * Each step's tier (v1.594.0). setupSteps() uses these, and every Playbooks page's "Used in" strip reads them,
 * so the page and the guide always agree on whether its content is required.
 */
export const SETUP_STEP_TIER: Record<SetupStepKey, SetupTier> = {
  demos_on: 'admin', demo_type: 'admin',
  products: 'required', use_cases: 'required',
  pains: 'recommended', discovery: 'recommended', rescue: 'recommended',
  value_statements: 'optional', stories: 'optional', objections: 'optional', competitors: 'optional', doc_sources: 'optional',
  personas: 'starter', outcomes: 'starter', open_questions: 'starter', prep_steps: 'starter', what_came_of_it: 'starter', follow_ups: 'starter',
}

/** Where a step is done: a Playbooks section, or an Admin section. */
export type SetupTarget = { kind: 'playbooks'; section: string } | { kind: 'admin'; section: string }

export interface SetupStep {
  key: SetupStepKey
  tier: SetupTier
  target: SetupTarget
  done: boolean
  /** The figure shown on the step (a count, or "n of m" with `of`). */
  count: number
  of?: number
  /** Ids of the products a required step still waits on (install view only), so the guide can draw each one. */
  missing?: string[]
  /** A starter list that was emptied: the step is shown as a warning, not as optional. */
  warn?: boolean
}

const PB = (section: string): SetupTarget => ({ kind: 'playbooks', section })
const ADMIN = (section: string): SetupTarget => ({ kind: 'admin', section })

/**
 * The guide's steps, for the whole install (productId null) or walked through one product. Product-scoped
 * content counts the product's own plus what is kept for All products; personas, documentation sources,
 * the After The Demo lists and Expected Next Steps are install-wide either way.
 */
export function setupSteps(status: PlaybookSetupStatus, productId: string | null): SetupStep[] {
  const product = productId === null ? null : status.products.find((p) => p.id === productId) ?? null
  const counts = product ? productContent(product, status.shared) : status.totals
  const readiness = status.products.map((p) => ({ p, r: productReadiness(p, status.shared) }))
  const offered = readiness.filter(({ r }) => r.published && r.onTeam)
  const steps: SetupStep[] = [
    { key: 'demos_on', tier: SETUP_STEP_TIER.demos_on, target: ADMIN('demo_settings'), done: status.demosEnabled, count: status.demosEnabled ? 1 : 0 },
    { key: 'demo_type', tier: SETUP_STEP_TIER.demo_type, target: ADMIN('activity_types'), done: status.demoTypeCount > 0, count: status.demoTypeCount },
  ]
  if (product) {
    const r = productReadiness(product, status.shared)
    steps.push(
      { key: 'products', tier: SETUP_STEP_TIER.products, target: PB('products'), done: r.published && r.onTeam, count: r.published && r.onTeam ? 1 : 0 },
      { key: 'use_cases', tier: SETUP_STEP_TIER.use_cases, target: PB('demo_steps'), done: r.hasSteps, count: counts.useCases },
    )
  } else {
    const withoutSteps = offered.filter(({ r }) => !r.hasSteps)
    steps.push(
      {
        key: 'products', tier: SETUP_STEP_TIER.products, target: PB('products'), done: offered.length > 0,
        count: offered.length, of: status.products.length,
        missing: readiness.filter(({ r }) => !(r.published && r.onTeam)).map(({ p }) => p.id),
      },
      {
        key: 'use_cases', tier: SETUP_STEP_TIER.use_cases, target: PB('demo_steps'),
        done: offered.length > 0 && withoutSteps.length === 0,
        count: offered.length - withoutSteps.length, of: offered.length,
        missing: withoutSteps.map(({ p }) => p.id),
      },
    )
  }
  const has = (key: SetupStepKey, section: string, n: number): SetupStep =>
    ({ key, tier: SETUP_STEP_TIER[key], target: PB(section), done: n > 0, count: n })
  const rc = status.reviewChoices
  const assessable = Math.min(rc.assessment, rc.sentiment)
  steps.push(
    has('pains', 'demo_pains', counts.pains),
    has('discovery', 'demo_discovery', counts.discovery),
    has('rescue', 'demo_rescue', counts.rescue),
    has('value_statements', 'demo_value_statements', counts.valueStatements),
    has('stories', 'demo_stories', counts.stories),
    has('objections', 'demo_objections', counts.objections),
    has('competitors', 'demo_competitors', counts.competitors),
    has('doc_sources', 'doc_sources', status.docSources),
    { ...has('personas', 'demo_roles', status.personas), warn: status.personas === 0 },
    // The built-in Expected Next Steps are always there; the count is the ones added.
    { key: 'outcomes', tier: SETUP_STEP_TIER.outcomes, target: PB('demo_outcomes'), done: true, count: counts.outcomes },
    { ...has('open_questions', 'demo_open_questions', counts.openQuestions), warn: counts.openQuestions === 0 },
    { ...has('prep_steps', 'demo_prep_steps', status.prepSteps), warn: status.prepSteps === 0 },
    // A Completed review needs an Assessment and a Sentiment, so an emptied list is a warning.
    { key: 'what_came_of_it', tier: SETUP_STEP_TIER.what_came_of_it, target: PB('demo_what_came_of_it'), done: assessable > 0, count: rc.assessment + rc.sentiment + rc.nextStep, warn: assessable === 0 },
    { ...has('follow_ups', 'demo_follow_ups', rc.followUp), warn: rc.followUp === 0 },
  )
  return steps
}

/** Steps done out of the steps that count toward progress (everything but the Admin settings). */
export function setupProgress(steps: readonly SetupStep[]): { done: number; total: number; requiredDone: number; requiredTotal: number } {
  const counted = steps.filter((s) => s.tier !== 'admin')
  const required = steps.filter((s) => s.tier === 'required' || s.tier === 'admin')
  return {
    done: counted.filter((s) => s.done).length,
    total: counted.length,
    requiredDone: required.filter((s) => s.done).length,
    requiredTotal: required.length,
  }
}

/**
 * The tier the guide opens on (v1.593.0): the first one, in setup order, with a step still to do. Later
 * tiers stay folded until it is finished; null once every step is done, so the whole guide folds.
 */
export function currentSetupTier(steps: readonly SetupStep[]): SetupTier | null {
  return SETUP_TIERS.find((tier) => steps.some((s) => s.tier === tier && !s.done)) ?? null
}

/** Share of the counted (Playbooks) steps that are done, 0–100, rounded down so 100 means all done. */
export function setupPercent(progress: { done: number; total: number }): number {
  return progress.total > 0 ? Math.floor((progress.done / progress.total) * 100) : 0
}
