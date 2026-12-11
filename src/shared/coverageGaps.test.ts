import { describe, it, expect } from 'vitest'
import { COVERAGE_MAX_ROWS, coverageStatus, summarizeCoverageGaps, type CoverageDeal } from './coverageGaps.js'

const TODAY = '2026-12-10'
const deal = (over: Partial<CoverageDeal>): CoverageDeal => ({
  name: 'Deal', owner: 'Rep', stage: 'Proposal', closeDate: '2027-03-01', createdDate: '2026-10-01', acv: 100, firstTouch: null, lastTouch: null, ...over,
})
const META = { scope: 'aligned' as const, asOf: null }

describe('coverageStatus', () => {
  it('is uncovered with no activity, quiet from 30 days on, covered before that', () => {
    expect(coverageStatus({ lastTouch: null }, TODAY)).toBe('uncovered')
    expect(coverageStatus({ lastTouch: '2026-11-10' }, TODAY)).toBe('quiet')
    expect(coverageStatus({ lastTouch: '2026-11-11' }, TODAY)).toBe('covered')
    expect(coverageStatus({ lastTouch: '2026-12-20' }, TODAY)).toBe('covered')
  })
})

describe('summarizeCoverageGaps', () => {
  it('counts every open deal once and lists only the gaps, largest first', () => {
    const out = summarizeCoverageGaps([
      deal({ name: 'Never', acv: 500 }),
      deal({ name: 'Quiet', acv: 900, firstTouch: '2026-10-05', lastTouch: '2026-10-20' }),
      deal({ name: 'Fresh', acv: 300, firstTouch: '2026-12-01', lastTouch: '2026-12-08' }),
    ], TODAY, META)
    expect(out.open).toEqual({ deals: 3, acv: 1700 })
    expect(out.uncovered).toEqual({ deals: 1, acv: 500 })
    expect(out.quiet).toEqual({ deals: 1, acv: 900 })
    expect(out.rows.map((r) => [r.name, r.status])).toEqual([['Quiet', 'quiet'], ['Never', 'uncovered']])
    expect(out.rows[0]).toMatchObject({ daysSinceTouch: 51, ageDays: 70 })
    expect(out.rows[1]).toMatchObject({ daysSinceTouch: null })
    expect(out.more).toBe(0)
  })

  it('counts a gap as closing soon inside 30 days or past its close date, never a covered deal', () => {
    const out = summarizeCoverageGaps([
      deal({ name: 'Soon', closeDate: '2027-01-09', acv: 10 }),
      deal({ name: 'Past', closeDate: '2026-11-30', acv: 20 }),
      deal({ name: 'Far', closeDate: '2027-01-10', acv: 40 }),
      deal({ name: 'No date', closeDate: null, acv: 80 }),
      deal({ name: 'Covered', closeDate: '2026-12-12', acv: 160, firstTouch: '2026-12-01', lastTouch: '2026-12-01' }),
    ], TODAY, META)
    expect(out.closingSoon).toEqual({ deals: 2, acv: 30 })
    expect(out.rows.find((r) => r.name === 'Past')!.daysToClose).toBe(-10)
    expect(out.rows.find((r) => r.name === 'No date')!.daysToClose).toBeNull()
  })

  it('buckets the wait for the first activity and takes its median', () => {
    const out = summarizeCoverageGaps([
      deal({ createdDate: '2026-10-01', firstTouch: '2026-10-03', lastTouch: '2026-12-09' }),
      deal({ createdDate: '2026-10-01', firstTouch: '2026-10-08', lastTouch: '2026-12-09' }),
      deal({ createdDate: '2026-10-01', firstTouch: '2026-10-21', lastTouch: '2026-12-09' }),
      deal({ createdDate: '2026-06-01', firstTouch: '2026-08-01', lastTouch: '2026-12-09' }),
      deal({ createdDate: '2026-01-01', firstTouch: '2026-06-01', lastTouch: '2026-12-09' }),
      // Logged before the deal existed: waited no time.
      deal({ createdDate: '2026-10-01', firstTouch: '2026-09-01', lastTouch: '2026-12-09' }),
      // No created date: touched, but in no bucket.
      deal({ createdDate: null, firstTouch: '2026-09-01', lastTouch: '2026-12-09' }),
      deal({}),
    ], TODAY, META)
    expect(out.firstTouch).toEqual({ medianDays: 14, week: 3, month: 1, quarter: 1, later: 1, never: 1 })
  })

  it('has no median with nothing touched', () => {
    expect(summarizeCoverageGaps([deal({})], TODAY, META).firstTouch.medianDays).toBeNull()
    expect(summarizeCoverageGaps([], TODAY, META)).toMatchObject({ open: { deals: 0, acv: 0 }, rows: [], stages: [] })
  })

  it('rolls stages up without regard to case, the largest uncovered amount first', () => {
    const out = summarizeCoverageGaps([
      deal({ stage: 'Proposal', acv: 100 }),
      deal({ stage: 'proposal ', acv: 50, firstTouch: '2026-12-01', lastTouch: '2026-12-01' }),
      deal({ stage: 'Discovery', acv: 400 }),
      deal({ stage: null, acv: 5, firstTouch: '2026-09-01', lastTouch: '2026-09-01' }),
    ], TODAY, META)
    expect(out.stages).toEqual([
      { stage: 'Discovery', deals: 1, acv: 400, uncovered: 1, uncoveredAcv: 400, quiet: 0 },
      { stage: 'Proposal', deals: 2, acv: 150, uncovered: 1, uncoveredAcv: 100, quiet: 0 },
      { stage: null, deals: 1, acv: 5, uncovered: 0, uncoveredAcv: 0, quiet: 1 },
    ])
  })

  it('caps the deal table and says how many it left out', () => {
    const many = Array.from({ length: COVERAGE_MAX_ROWS + 3 }, (_, i) => deal({ name: `D${i}`, acv: i }))
    const out = summarizeCoverageGaps(many, TODAY, { scope: 'all', asOf: '2026-12-10T00:00:00.000Z' })
    expect(out.rows).toHaveLength(COVERAGE_MAX_ROWS)
    expect(out.rows[0]!.name).toBe(`D${COVERAGE_MAX_ROWS + 2}`)
    expect(out.more).toBe(3)
    expect(out.uncovered.deals).toBe(COVERAGE_MAX_ROWS + 3)
    expect(out.scope).toBe('all')
  })

  it('treats a negative or broken amount as zero', () => {
    expect(summarizeCoverageGaps([deal({ acv: -5 }), deal({ acv: Number.NaN })], TODAY, META).uncovered).toEqual({ deals: 2, acv: 0 })
  })
})
