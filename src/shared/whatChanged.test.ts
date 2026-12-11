import { describe, expect, it } from 'vitest'
import {
  CHECK_FIELDS, DEFAULT_WHAT_CHANGED, WHAT_CHANGED_BOUNDS, WHAT_CHANGED_CHECKS, fitsBounds, normalizeWhatChanged,
  whatChangedProblems,
} from './whatChanged.js'

describe('What Changed settings', () => {
  it('defaults pass their own checks', () => {
    expect(whatChangedProblems(DEFAULT_WHAT_CHANGED)).toEqual([])
  })

  it('every number field belongs to General or to one check', () => {
    const general = ['baselineWeeks', 'minHistoryWeeks', 'maxFindings']
    const inChecks = WHAT_CHANGED_CHECKS.flatMap((c) => CHECK_FIELDS[c])
    expect([...general, ...inChecks].sort()).toEqual(Object.keys(WHAT_CHANGED_BOUNDS).sort())
  })

  it('refuses values off the range or the step', () => {
    expect(fitsBounds('accountSpikeRatio', 2.5)).toBe(true)
    expect(fitsBounds('accountSpikeRatio', 2.3)).toBe(false)
    expect(fitsBounds('baselineWeeks', 3)).toBe(false)
    expect(fitsBounds('capacityOverPct', 100)).toBe(false)
  })

  it('refuses week counts longer than the baseline window', () => {
    const bad = whatChangedProblems({ ...DEFAULT_WHAT_CHANGED, baselineWeeks: 6, minHistoryWeeks: 7 })
    expect(bad).toEqual(['minHistoryWeeks'])
  })

  it('normalize falls back per field and caps week counts', () => {
    const s = normalizeWhatChanged({ baselineWeeks: 5, maxFindings: 999, stoppedMinActiveWeeks: 9, checks: { sync_failures: false, nope: true } })
    expect(s.baselineWeeks).toBe(5)
    expect(s.maxFindings).toBe(DEFAULT_WHAT_CHANGED.maxFindings)
    expect(s.stoppedMinActiveWeeks).toBe(5)
    expect(s.minHistoryWeeks).toBe(4)
    expect(s.checks.sync_failures).toBe(false)
    expect(s.checks.account_burn_spike).toBe(true)
    expect(normalizeWhatChanged(null)).toEqual(DEFAULT_WHAT_CHANGED)
  })
})
