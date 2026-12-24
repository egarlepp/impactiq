// v1.603.0: settings for the leader dashboards' "What Changed" panel
// (services/dashboards/anomalies.ts). App-wide defaults live in
// system_settings ('what_changed_settings'); a team can have its own copy in
// team_what_changed_settings. A single team uses its own copy when it has
// one, else the app-wide one; All Teams (several teams pooled) always uses the
// app-wide one. Severity levels (red / amber / grey) are not settings.

export const WHAT_CHANGED_CHECKS = [
  'account_burn_spike',
  'contributor_over_capacity',
  'contributor_logging_stopped',
  'activity_type_shift',
  'unlinked_spike',
  'sync_failures',
  // v1.604.0: five more, off by default (at most MAX_CHECKS_ON run at once).
  'deal_gone_quiet',
  'drafts_piling_up',
  'contributor_under_capacity',
  'demo_trouble',
  'logging_lag',
  // v1.622.0: added per reader (services/dashboards/skillSlip.ts), since it reads assessment scores.
  'skill_slipped',
] as const

export type WhatChangedCheck = (typeof WHAT_CHANGED_CHECKS)[number]

/**
 * v1.605.0: the checks grouped by what they catch, for Admin → What Changed.
 * Every check is in exactly one category (whatChanged.test.ts).
 */
export const WHAT_CHANGED_CATEGORIES = [
  { key: 'workload', checks: ['contributor_over_capacity', 'contributor_under_capacity', 'contributor_logging_stopped', 'activity_type_shift'] },
  { key: 'deals', checks: ['account_burn_spike', 'deal_gone_quiet', 'demo_trouble', 'skill_slipped'] },
  { key: 'data', checks: ['unlinked_spike', 'sync_failures', 'drafts_piling_up', 'logging_lag'] },
] as const satisfies readonly { key: string; checks: readonly WhatChangedCheck[] }[]

export type WhatChangedCategory = (typeof WHAT_CHANGED_CATEGORIES)[number]['key']

/** A category's checks with the ones that are on first, each half keeping the category's order. */
export function checksOnFirst(checks: readonly WhatChangedCheck[], on: Partial<Record<WhatChangedCheck, boolean>>): WhatChangedCheck[] {
  return [...checks.filter((c) => on[c]), ...checks.filter((c) => !on[c])]
}

/** v1.604.0: at most this many checks can be on at once, so the panel doesn't become noise. */
export const MAX_CHECKS_ON = 6

/** Checks that read activities, so they can ignore chosen activity types (demo_trouble reads demos, skill_slipped scores). */
export const TYPE_FILTER_CHECKS: readonly WhatChangedCheck[] = [
  'account_burn_spike', 'contributor_over_capacity', 'contributor_logging_stopped', 'activity_type_shift',
  'unlinked_spike', 'sync_failures', 'deal_gone_quiet', 'drafts_piling_up', 'contributor_under_capacity', 'logging_lag',
]

/** Most activity type names one check can ignore, and the longest name kept. */
export const MAX_IGNORED_TYPES = 30
export const MAX_TYPE_NAME = 100

export interface WhatChangedSettings {
  /** Weeks before the last full week that form "normal". */
  baselineWeeks: number
  /** Baseline weeks with team activity needed before baseline checks run. */
  minHistoryWeeks: number
  /** Findings shown; the rest are counted. */
  maxFindings: number
  checks: Record<WhatChangedCheck, boolean>
  accountMinWeekHours: number
  accountMinActiveWeeks: number
  accountSpikeRatio: number
  capacityOverPct: number
  stoppedMinActiveWeeks: number
  typeMinBaselineHours: number
  typeSurgeRatio: number
  /** Collapse = hours fell by at least this percent against the usual week. */
  typeCollapsePct: number
  unlinkedMinCount: number
  unlinkedMinSharePct: number
  unlinkedMinJumpPct: number
  syncFailureMin: number
  /** Deal gone quiet: weeks an open Opportunity was worked in the window, the last of them the week before. */
  quietMinActiveWeeks: number
  /** Deal gone quiet: least hours in a worked week, on average. */
  quietMinHours: number
  draftsMinCount: number
  draftsRatio: number
  /** Under capacity at or below this percent of target (and more than nothing logged). */
  capacityUnderPct: number
  demoNoShowMin: number
  demoReviewDays: number
  demoReviewMin: number
  /** Logging lag: the week's average days from an activity's end to when it was logged. */
  lagMinDays: number
  lagRatio: number
  lagMinCount: number
  /** Skill slipped: scored calls and demos last week that showed the criterion. */
  skillMinScored: number
  /** Skill slipped: levels (of 5) it fell below its usual average. */
  skillMinDrop: number
  /** Activity type names (any case) each check leaves out; only TYPE_FILTER_CHECKS read it. */
  ignoredTypes: Partial<Record<WhatChangedCheck, string[]>>
}

export type WhatChangedNumberField = Exclude<keyof WhatChangedSettings, 'checks' | 'ignoredTypes'>

export const DEFAULT_WHAT_CHANGED: WhatChangedSettings = {
  baselineWeeks: 8,
  minHistoryWeeks: 4,
  maxFindings: 6,
  checks: {
    account_burn_spike: true,
    contributor_over_capacity: true,
    contributor_logging_stopped: true,
    activity_type_shift: true,
    unlinked_spike: true,
    sync_failures: true,
    deal_gone_quiet: false,
    drafts_piling_up: false,
    contributor_under_capacity: false,
    demo_trouble: false,
    logging_lag: false,
    skill_slipped: false,
  },
  accountMinWeekHours: 8,
  accountMinActiveWeeks: 3,
  accountSpikeRatio: 2.5,
  capacityOverPct: 125,
  stoppedMinActiveWeeks: 4,
  typeMinBaselineHours: 5,
  typeSurgeRatio: 2.5,
  typeCollapsePct: 60,
  unlinkedMinCount: 5,
  unlinkedMinSharePct: 25,
  unlinkedMinJumpPct: 15,
  syncFailureMin: 3,
  quietMinActiveWeeks: 3,
  quietMinHours: 3,
  draftsMinCount: 5,
  draftsRatio: 2,
  capacityUnderPct: 50,
  demoNoShowMin: 2,
  demoReviewDays: 7,
  demoReviewMin: 3,
  lagMinDays: 3,
  lagRatio: 2,
  lagMinCount: 5,
  skillMinScored: 5,
  skillMinDrop: 1,
  ignoredTypes: {},
}

/** Allowed range and step per number field; the page and the server use the same bounds. */
export const WHAT_CHANGED_BOUNDS: Record<WhatChangedNumberField, { min: number; max: number; step: number }> = {
  baselineWeeks: { min: 4, max: 26, step: 1 },
  minHistoryWeeks: { min: 1, max: 26, step: 1 },
  maxFindings: { min: 1, max: 20, step: 1 },
  accountMinWeekHours: { min: 1, max: 200, step: 1 },
  accountMinActiveWeeks: { min: 1, max: 26, step: 1 },
  accountSpikeRatio: { min: 1.5, max: 10, step: 0.5 },
  capacityOverPct: { min: 105, max: 300, step: 5 },
  stoppedMinActiveWeeks: { min: 1, max: 26, step: 1 },
  typeMinBaselineHours: { min: 1, max: 200, step: 1 },
  typeSurgeRatio: { min: 1.5, max: 10, step: 0.5 },
  typeCollapsePct: { min: 10, max: 100, step: 5 },
  unlinkedMinCount: { min: 1, max: 500, step: 1 },
  unlinkedMinSharePct: { min: 5, max: 100, step: 5 },
  unlinkedMinJumpPct: { min: 1, max: 100, step: 1 },
  syncFailureMin: { min: 1, max: 500, step: 1 },
  quietMinActiveWeeks: { min: 2, max: 26, step: 1 },
  quietMinHours: { min: 1, max: 100, step: 1 },
  draftsMinCount: { min: 2, max: 200, step: 1 },
  draftsRatio: { min: 1.5, max: 10, step: 0.5 },
  capacityUnderPct: { min: 10, max: 95, step: 5 },
  demoNoShowMin: { min: 1, max: 50, step: 1 },
  demoReviewDays: { min: 1, max: 60, step: 1 },
  demoReviewMin: { min: 1, max: 100, step: 1 },
  lagMinDays: { min: 1, max: 60, step: 1 },
  lagRatio: { min: 1.5, max: 10, step: 0.5 },
  lagMinCount: { min: 1, max: 500, step: 1 },
  // Three people have to be scored in the week, so fewer scores could never count.
  skillMinScored: { min: 3, max: 100, step: 1 },
  skillMinDrop: { min: 0.5, max: 4, step: 0.5 },
}

/** Number fields that count baseline weeks, so they can't exceed baselineWeeks. */
export const WEEK_COUNT_FIELDS: readonly WhatChangedNumberField[] = ['minHistoryWeeks', 'accountMinActiveWeeks', 'stoppedMinActiveWeeks', 'quietMinActiveWeeks']

/** Which number fields belong to each check, in the order the page shows them. */
export const CHECK_FIELDS: Record<WhatChangedCheck, readonly WhatChangedNumberField[]> = {
  account_burn_spike: ['accountSpikeRatio', 'accountMinWeekHours', 'accountMinActiveWeeks'],
  contributor_over_capacity: ['capacityOverPct'],
  contributor_logging_stopped: ['stoppedMinActiveWeeks'],
  activity_type_shift: ['typeSurgeRatio', 'typeCollapsePct', 'typeMinBaselineHours'],
  unlinked_spike: ['unlinkedMinSharePct', 'unlinkedMinJumpPct', 'unlinkedMinCount'],
  sync_failures: ['syncFailureMin'],
  deal_gone_quiet: ['quietMinActiveWeeks', 'quietMinHours'],
  drafts_piling_up: ['draftsMinCount', 'draftsRatio'],
  contributor_under_capacity: ['capacityUnderPct'],
  demo_trouble: ['demoNoShowMin', 'demoReviewMin', 'demoReviewDays'],
  logging_lag: ['lagMinDays', 'lagRatio', 'lagMinCount'],
  skill_slipped: ['skillMinDrop', 'skillMinScored'],
}

const NUMBER_FIELDS = Object.keys(WHAT_CHANGED_BOUNDS) as WhatChangedNumberField[]

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** Whether a value fits its field's range and step. */
export function fitsBounds(field: WhatChangedNumberField, value: number): boolean {
  const b = WHAT_CHANGED_BOUNDS[field]
  if (!isNum(value) || value < b.min || value > b.max) return false
  const steps = (value - b.min) / b.step
  return Math.abs(steps - Math.round(steps)) < 1e-9
}

/** A problem with a settings object: a number field, too many checks on, or a bad ignored-types list. */
export type WhatChangedProblem = WhatChangedNumberField | 'checks' | 'ignoredTypes'

export function checksOn(s: Pick<WhatChangedSettings, 'checks'>): number {
  return WHAT_CHANGED_CHECKS.filter((c) => s.checks[c]).length
}

/**
 * The problems with a full settings object; empty means it can be saved. Week
 * counts can't be longer than the baseline window, at most MAX_CHECKS_ON
 * checks can be on, and only TYPE_FILTER_CHECKS take ignored types.
 */
export function whatChangedProblems(s: WhatChangedSettings): WhatChangedProblem[] {
  const bad: WhatChangedProblem[] = NUMBER_FIELDS.filter((f) => !fitsBounds(f, s[f]))
  for (const f of WEEK_COUNT_FIELDS) {
    if (!bad.includes(f) && isNum(s[f]) && isNum(s.baselineWeeks) && s[f] > s.baselineWeeks) bad.push(f)
  }
  if (checksOn(s) > MAX_CHECKS_ON) bad.push('checks')
  const ignored = Object.entries(s.ignoredTypes ?? {})
  const badList = ignored.some(([check, names]) =>
    !TYPE_FILTER_CHECKS.includes(check as WhatChangedCheck)
    || !Array.isArray(names) || names.length > MAX_IGNORED_TYPES
    || names.some((n) => typeof n !== 'string' || !n.trim() || n.length > MAX_TYPE_NAME))
  if (badList) bad.push('ignoredTypes')
  return bad
}

/** Trimmed, de-duplicated (any case) names, empty lists dropped. */
export function cleanIgnoredTypes(raw: unknown): Partial<Record<WhatChangedCheck, string[]>> {
  const out: Partial<Record<WhatChangedCheck, string[]>> = {}
  if (!raw || typeof raw !== 'object') return out
  const src = raw as Record<string, unknown>
  for (const c of TYPE_FILTER_CHECKS) {
    const list = src[c]
    if (!Array.isArray(list)) continue
    const seen = new Set<string>()
    const names: string[] = []
    for (const v of list) {
      if (typeof v !== 'string') continue
      const name = v.trim().slice(0, MAX_TYPE_NAME)
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      names.push(name)
    }
    if (names.length > 0) out[c] = names.slice(0, MAX_IGNORED_TYPES)
  }
  return out
}

/**
 * Reads stored settings: any missing or out-of-range value falls back to the
 * default, and week counts are capped at the baseline window. Saved values are
 * checked strictly on write (whatChangedProblems), so this only matters for a
 * row written before a field existed.
 */
export function normalizeWhatChanged(raw: unknown): WhatChangedSettings {
  const src = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const out: WhatChangedSettings = { ...DEFAULT_WHAT_CHANGED, checks: { ...DEFAULT_WHAT_CHANGED.checks }, ignoredTypes: {} }
  for (const f of NUMBER_FIELDS) {
    const v = src[f]
    if (isNum(v) && fitsBounds(f, v)) out[f] = v
  }
  for (const f of WEEK_COUNT_FIELDS) out[f] = Math.min(out[f], out.baselineWeeks)
  const checks = src['checks'] && typeof src['checks'] === 'object' ? src['checks'] as Record<string, unknown> : {}
  for (const c of WHAT_CHANGED_CHECKS) {
    if (typeof checks[c] === 'boolean') out.checks[c] = checks[c] as boolean
  }
  // Never more than MAX_CHECKS_ON on: the later ones in the list go off.
  let on = 0
  for (const c of WHAT_CHANGED_CHECKS) {
    if (!out.checks[c]) continue
    on += 1
    if (on > MAX_CHECKS_ON) out.checks[c] = false
  }
  out.ignoredTypes = cleanIgnoredTypes(src['ignoredTypes'])
  return out
}

/** The parts of the settings the panel shows its viewers. */
export interface WhatChangedSummary {
  baselineWeeks: number
  minHistoryWeeks: number
  maxFindings: number
  checks: Record<WhatChangedCheck, boolean>
  /** v1.604.0: activity types each check leaves out. */
  ignoredTypes: Partial<Record<WhatChangedCheck, string[]>>
  /** v1.604.0: whether the Demos feature is on (demo_trouble runs only then). */
  demosOn: boolean
  /** True when a single team's own settings were used. */
  teamCustom: boolean
}
