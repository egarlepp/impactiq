import { describe, it, expect } from 'vitest'
import { summarizeDemoOutcomes, winRate, type DemoOutcomeInput } from './demoOutcomes.js'
import type { StageOutcome } from './stageOutcomes.js'

const demo = (id: string, at: string, dealKey: string | null, outcome: StageOutcome = 'pipeline', extra: Partial<DemoOutcomeInput> = {}, acv = 100): DemoOutcomeInput => ({
  demoId: id, at, assessmentCategory: 'fit', nextStep: null,
  deal: dealKey ? { key: dealKey, name: dealKey, accountName: 'Acme', stage: 'S', outcome, acv } : null,
  ...extra,
})

describe('summarizeDemoOutcomes', () => {
  it('counts a deal once, at its most recent demo', () => {
    const out = summarizeDemoOutcomes([
      demo('1', '2026-01-01T10:00:00.000Z', 'a', 'won', { assessmentCategory: 'gap' }),
      demo('2', '2026-02-01T10:00:00.000Z', 'a', 'won', { assessmentCategory: 'fit' }),
      demo('3', '2026-02-02T10:00:00.000Z', null),
    ])
    expect(out.totals).toMatchObject({ demosHeld: 3, demosWithoutDeal: 1, deals: 1, won: 1, lost: 0, open: 0 })
    expect(out.totals.acv).toEqual({ pipeline: 0, won: 100, lost: 0 })
    expect(out.assessments.find((a) => a.key === 'fit')).toMatchObject({ deals: 1, won: 1 })
    expect(out.assessments.find((a) => a.key === 'gap')).toMatchObject({ deals: 0 })
    expect(out.deals[0]).toMatchObject({ demos: 2, assessment: 'fit', outcome: 'won' })
  })

  it('keeps Cancelled and Duplicate deals out of every figure', () => {
    const out = summarizeDemoOutcomes([demo('1', '2026-01-01T10:00:00.000Z', 'a', 'cancelled'), demo('2', '2026-01-01T10:00:00.000Z', 'b', 'lost', {}, 40)])
    expect(out.totals).toMatchObject({ deals: 1, lost: 1, excludedDeals: 1 })
    expect(out.totals.acv).toEqual({ pipeline: 0, won: 0, lost: 40 })
    expect(out.deals).toHaveLength(1)
  })

  it('groups next steps by key or written label and follows an evaluation request', () => {
    const out = summarizeDemoOutcomes([
      demo('1', '2026-01-10T10:00:00.000Z', 'a', 'pipeline', { nextStep: { key: 'eval_requested', label: null } }),
      demo('2', '2026-01-10T10:00:00.000Z', 'b', 'pipeline', { nextStep: { key: 'eval_requested', label: null } }),
      demo('3', '2026-01-10T10:00:00.000Z', 'c', 'won', { nextStep: { key: null, label: ' Legal Review ' } }),
      demo('4', '2026-01-10T10:00:00.000Z', 'd', 'lost', { nextStep: { key: null, label: 'legal review' } }),
    ], new Map([['a', '2026-01-20'], ['b', '2026-01-05']]))
    expect(out.totals).toMatchObject({ evalRequested: 2, evalStarted: 1 })
    expect(out.nextSteps).toHaveLength(2)
    expect(out.nextSteps.find((s) => s.key === null)).toMatchObject({ label: 'Legal Review', deals: 2, won: 1, lost: 1 })
  })

  it('reports an unknown or missing assessment only when a deal has one', () => {
    const out = summarizeDemoOutcomes([demo('1', '2026-01-01T10:00:00.000Z', 'a', 'pipeline', { assessmentCategory: null })])
    expect(out.assessments.map((a) => a.key)).toEqual(['fit', 'partial', 'gap', 'not_fit', 'none'])
  })
})

describe('winRate', () => {
  it('is won over closed, null with nothing closed', () => {
    expect(winRate({ won: 3, lost: 1 })).toBe(75)
    expect(winRate({ won: 0, lost: 0 })).toBeNull()
  })
})
