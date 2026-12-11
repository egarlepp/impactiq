import { describe, it, expect } from 'vitest'
import { seHourBucket, summarizeSeWinRate, winRatePct, wonAcvPct, type WinRateDeal } from './seWinRate.js'

const deal = (over: Partial<WinRateDeal>): WinRateDeal => ({ outcome: 'won', acv: 100, hours: 0, activities: 0, period: 'Q4 2026', periodOrder: 20264, ...over })

describe('seHourBucket', () => {
  it('is none without an activity, whatever the hours, and bands the rest by hours', () => {
    expect(seHourBucket(12, 0)).toBe('none')
    expect(seHourBucket(0, 1)).toBe('light')
    expect(seHourBucket(5, 2)).toBe('light')
    expect(seHourBucket(5.5, 2)).toBe('medium')
    expect(seHourBucket(20, 3)).toBe('medium')
    expect(seHourBucket(50, 9)).toBe('heavy')
    expect(seHourBucket(50.1, 9)).toBe('deep')
  })
})

describe('rates', () => {
  it('have no value with nothing to divide by', () => {
    expect(winRatePct({ deals: 0, won: 0 })).toBeNull()
    expect(winRatePct({ deals: 3, won: 2 })).toBe(67)
    expect(wonAcvPct({ wonAcv: 0, lostAcv: 0 })).toBeNull()
    expect(wonAcvPct({ wonAcv: 300, lostAcv: 100 })).toBe(75)
  })
})

describe('summarizeSeWinRate', () => {
  it('splits closed deals by SE activity and keeps Won and Lost apart', () => {
    const out = summarizeSeWinRate([
      deal({ outcome: 'won', acv: 1000, hours: 12, activities: 4 }),
      deal({ outcome: 'won', acv: 500, hours: 2.25, activities: 1 }),
      deal({ outcome: 'lost', acv: 300, hours: 60, activities: 9 }),
      deal({ outcome: 'won', acv: 50 }),
      deal({ outcome: 'lost', acv: 70 }),
      deal({ outcome: 'lost', acv: 30 }),
    ], 'aligned')
    expect(out.scope).toBe('aligned')
    expect(out.withSe).toEqual({ deals: 3, won: 2, lost: 1, wonAcv: 1500, lostAcv: 300, wonHours: 14.3, lostHours: 60 })
    expect(out.withoutSe).toEqual({ deals: 3, won: 1, lost: 2, wonAcv: 50, lostAcv: 100, wonHours: 0, lostHours: 0 })
    expect(out.buckets.map((b) => [b.key, b.group.deals, b.group.won])).toEqual([
      ['none', 3, 1], ['light', 1, 1], ['medium', 1, 1], ['heavy', 0, 0], ['deep', 1, 0],
    ])
  })

  it('lists quarters oldest first, each split the same way', () => {
    const out = summarizeSeWinRate([
      deal({ period: 'Q1 2027', periodOrder: 20271, outcome: 'lost', acv: 10 }),
      deal({ period: 'Q3 2026', periodOrder: 20263, hours: 3, activities: 1, acv: 20 }),
      deal({ period: 'Q1 2027', periodOrder: 20271, hours: 8, activities: 2, acv: 40 }),
    ], 'all')
    expect(out.periods.map((p) => p.label)).toEqual(['Q3 2026', 'Q1 2027'])
    expect(out.periods[1]).toMatchObject({ withSe: { deals: 1, wonAcv: 40 }, withoutSe: { deals: 1, lost: 1, lostAcv: 10 } })
  })

  it('ignores hours on a deal with no activity and a broken amount', () => {
    const out = summarizeSeWinRate([deal({ hours: 9, activities: 0, acv: Number.NaN }), deal({ hours: -3, activities: 1, acv: -5 })], 'all')
    expect(out.withoutSe).toMatchObject({ deals: 1, wonAcv: 0, wonHours: 0 })
    expect(out.withSe).toMatchObject({ deals: 1, wonAcv: 0, wonHours: 0 })
    expect(summarizeSeWinRate([], 'all').periods).toEqual([])
  })
})
