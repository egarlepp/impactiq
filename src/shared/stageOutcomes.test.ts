import { describe, expect, it } from 'vitest'
import { acvSplitTotal, addToAcvSplit, emptyAcvSplit, stageOutcomeMapOf, stageOutcomeOf } from './stageOutcomes.js'

describe('stageOutcomeOf', () => {
  const map = stageOutcomeMapOf([
    { stage: 'Closed Cancelled', outcome: 'cancelled' },
    { stage: 'Closed Won - Pending', outcome: 'pipeline' },
  ])

  it('uses the admin setting, matched without case or spaces', () => {
    expect(stageOutcomeOf({ stage: ' closed cancelled ', isClosed: true, isWon: false }, map)).toBe('cancelled')
    expect(stageOutcomeOf({ stage: 'Closed Won - Pending', isClosed: true, isWon: true }, map)).toBe('pipeline')
  })

  it("falls back to the CRM's closed and won flags", () => {
    expect(stageOutcomeOf({ stage: 'Negotiation', isClosed: false, isWon: false }, map)).toBe('pipeline')
    expect(stageOutcomeOf({ stage: 'Closed Won', isClosed: true, isWon: true }, map)).toBe('won')
    expect(stageOutcomeOf({ stage: null, isClosed: true, isWon: false }, map)).toBe('lost')
  })
})

describe('addToAcvSplit', () => {
  it('puts each outcome in its bucket and leaves Cancelled and Duplicate out', () => {
    const split = emptyAcvSplit()
    addToAcvSplit(split, 'pipeline', 100)
    addToAcvSplit(split, 'won', 50)
    addToAcvSplit(split, 'lost', 20)
    addToAcvSplit(split, 'cancelled', 1000)
    addToAcvSplit(split, 'duplicate', 1000)
    addToAcvSplit(split, 'won', Number.NaN)
    expect(split).toEqual({ pipeline: 100, won: 50, lost: 20 })
    expect(acvSplitTotal(split)).toBe(170)
  })
})
