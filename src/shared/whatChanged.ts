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
] as const

export type WhatChangedCheck = (typeof WHAT_CHANGED_CHECKS)[number]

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
}

export type WhatChangedNumberField = Exclude<keyof WhatChangedSettings, 'checks'>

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
}

/** Number fields that count baseline weeks, so they can't exceed baselineWeeks. */
export const WEEK_COUNT_FIELDS: readonly WhatChangedNumberField[] = ['minHistoryWeeks', 'accountMinActiveWeeks', 'stoppedMinActiveWeeks']

/** Which number fields belong to each check, in the order the page shows them. */
export const CHECK_FIELDS: Record<WhatChangedCheck, readonly WhatChangedNumberField[]> = {
  account_burn_spike: ['accountSpikeRatio', 'accountMinWeekHours', 'accountMinActiveWeeks'],
  contributor_over_capacity: ['capacityOverPct'],
  contributor_logging_stopped: ['stoppedMinActiveWeeks'],
  activity_type_shift: ['typeSurgeRatio', 'typeCollapsePct', 'typeMinBaselineHours'],
  unlinked_spike: ['unlinkedMinSharePct', 'unlinkedMinJumpPct', 'unlinkedMinCount'],
  sync_failures: ['syncFailureMin'],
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

/**
 * The problems with a full settings object, as field names; empty means it
 * can be saved. Week counts can't be longer than the baseline window.
 */
export function whatChangedProblems(s: WhatChangedSettings): WhatChangedNumberField[] {
  const bad = NUMBER_FIELDS.filter((f) => !fitsBounds(f, s[f]))
  for (const f of WEEK_COUNT_FIELDS) {
    if (!bad.includes(f) && isNum(s[f]) && isNum(s.baselineWeeks) && s[f] > s.baselineWeeks) bad.push(f)
  }
  return bad
}

/**
 * Reads stored settings: any missing or out-of-range value falls back to the
 * default, and week counts are capped at the baseline window. Saved values are
 * checked strictly on write (whatChangedProblems), so this only matters for a
 * row written before a field existed.
 */
export function normalizeWhatChanged(raw: unknown): WhatChangedSettings {
  const src = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const out = { ...DEFAULT_WHAT_CHANGED, checks: { ...DEFAULT_WHAT_CHANGED.checks } }
  for (const f of NUMBER_FIELDS) {
    const v = src[f]
    if (isNum(v) && fitsBounds(f, v)) out[f] = v
  }
  for (const f of WEEK_COUNT_FIELDS) out[f] = Math.min(out[f], out.baselineWeeks)
  const checks = src['checks'] && typeof src['checks'] === 'object' ? src['checks'] as Record<string, unknown> : {}
  for (const c of WHAT_CHANGED_CHECKS) {
    if (typeof checks[c] === 'boolean') out.checks[c] = checks[c] as boolean
  }
  return out
}

/** The parts of the settings the panel shows its viewers. */
export interface WhatChangedSummary {
  baselineWeeks: number
  minHistoryWeeks: number
  maxFindings: number
  checks: Record<WhatChangedCheck, boolean>
  /** True when a single team's own settings were used. */
  teamCustom: boolean
}
