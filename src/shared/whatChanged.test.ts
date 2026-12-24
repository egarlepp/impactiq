import { describe, expect, it } from 'vitest'
import {
  CHECK_FIELDS, DEFAULT_WHAT_CHANGED, WHAT_CHANGED_BOUNDS, WHAT_CHANGED_CHECKS, fitsBounds, normalizeWhatChanged,
  MAX_CHECKS_ON, cleanIgnoredTypes, checksOn, whatChangedProblems,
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

  it('allows at most MAX_CHECKS_ON checks on, and the defaults use all of them', () => {
    expect(checksOn(DEFAULT_WHAT_CHANGED)).toBe(MAX_CHECKS_ON)
    const seven = { ...DEFAULT_WHAT_CHANGED, checks: { ...DEFAULT_WHAT_CHANGED.checks, logging_lag: true } }
    expect(whatChangedProblems(seven)).toEqual(['checks'])
    expect(checksOn(normalizeWhatChanged(seven))).toBe(MAX_CHECKS_ON)
    expect(normalizeWhatChanged(seven).checks.logging_lag).toBe(false)
  })

  it('keeps the skill check off until someone turns it on (v1.622.0)', () => {
    expect(DEFAULT_WHAT_CHANGED.checks.skill_slipped).toBe(false)
    expect(fitsBounds('skillMinDrop', 1.5)).toBe(true)
    expect(fitsBounds('skillMinDrop', 0)).toBe(false)
    // Fewer than three scores can't come from three people.
    expect(fitsBounds('skillMinScored', 2)).toBe(false)
  })

  it('ignored types: only activity checks, cleaned on read', () => {
    expect(whatChangedProblems({ ...DEFAULT_WHAT_CHANGED, ignoredTypes: { demo_trouble: ['Demo'] } })).toEqual(['ignoredTypes'])
    expect(whatChangedProblems({ ...DEFAULT_WHAT_CHANGED, ignoredTypes: { activity_type_shift: [' '] } })).toEqual(['ignoredTypes'])
    expect(cleanIgnoredTypes({ activity_type_shift: [' Meeting ', 'meeting', 'Demo'], demo_trouble: ['X'], sync_failures: [] }))
      .toEqual({ activity_type_shift: ['Meeting', 'Demo'] })
  })
})

describe('What Changed categories (v1.605.0)', () => {
  it('puts every check in exactly one category', async () => {
    const { WHAT_CHANGED_CATEGORIES, WHAT_CHANGED_CHECKS } = await import('./whatChanged.js')
    const listed = WHAT_CHANGED_CATEGORIES.flatMap((c) => [...c.checks])
    expect([...listed].sort()).toEqual([...WHAT_CHANGED_CHECKS].sort())
    expect(new Set(listed).size).toBe(listed.length)
  })

  it('lists the checks that are on first, keeping the order within each half', async () => {
    const { checksOnFirst } = await import('./whatChanged.js')
    expect(checksOnFirst(['unlinked_spike', 'sync_failures', 'drafts_piling_up', 'logging_lag'], { drafts_piling_up: true, sync_failures: true }))
      .toEqual(['sync_failures', 'drafts_piling_up', 'unlinked_spike', 'logging_lag'])
  })
})
