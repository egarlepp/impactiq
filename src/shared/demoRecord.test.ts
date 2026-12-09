import { describe, it, expect } from 'vitest'
import { cleanDemoRoles, cleanExpectedOutcomes, demoActivityAction, demoHasDeal, demoPhase } from './demoRecord.js'

describe('demo record helpers', () => {
  it('cleans roles: trimmed, no blanks, no repeats', () => {
    expect(cleanDemoRoles([' CISO ', 'ciso', '', 'IT lead'])).toEqual(['CISO', 'IT lead'])
  })

  it('keeps known outcomes in list order', () => {
    expect(cleanExpectedOutcomes(['other', 'nope', 'evaluation', 'evaluation'])).toEqual(['evaluation', 'other'])
  })

  it('says plan, start or review from the meeting time', () => {
    const start = '2027-01-12T15:00:00.000Z'
    const at = (iso: string) => new Date(iso)
    expect(demoPhase(null, 30)).toBe('plan')
    expect(demoPhase('not a date', 30)).toBe('plan')
    expect(demoPhase(start, 30, at('2027-01-12T13:59:00.000Z'))).toBe('plan')
    expect(demoPhase(start, 30, at('2027-01-12T14:00:00.000Z'))).toBe('start')
    expect(demoPhase(start, 30, at('2027-01-12T15:29:00.000Z'))).toBe('start')
    expect(demoPhase(start, 30, at('2027-01-12T15:30:00.000Z'))).toBe('review')
    // With no meeting length an hour is assumed.
    expect(demoPhase(start, null, at('2027-01-12T15:45:00.000Z'))).toBe('start')
  })

  it('names the demo button on an activity from its time and whether a demo was planned', () => {
    const start = '2027-01-12T15:00:00.000Z'
    const end = '2027-01-12T15:30:00.000Z'
    const at = (iso: string) => new Date(iso)
    expect(demoActivityAction(start, end, false, at('2027-01-12T13:00:00.000Z'))).toBe('plan')
    expect(demoActivityAction(start, end, true, at('2027-01-12T13:00:00.000Z'))).toBe('plan')
    expect(demoActivityAction(start, end, false, at('2027-01-12T14:30:00.000Z'))).toBe('start')
    expect(demoActivityAction(start, end, true, at('2027-01-12T15:29:00.000Z'))).toBe('start')
    expect(demoActivityAction(start, end, true, at('2027-01-12T15:30:00.000Z'))).toBe('review')
    expect(demoActivityAction(start, end, false, at('2027-01-12T16:00:00.000Z'))).toBe('log')
    // An end at or before the start counts as an hour.
    expect(demoActivityAction(start, start, false, at('2027-01-12T15:45:00.000Z'))).toBe('start')
  })
})

describe('demoHasDeal', () => {
  it('counts an Opportunity, a typed deal name or No deal yet', () => {
    expect(demoHasDeal({ recordType: 'Opportunity', dealName: null, noDeal: false })).toBe(true)
    expect(demoHasDeal({ recordType: null, dealName: 'Renewal 2027', noDeal: false })).toBe(true)
    expect(demoHasDeal({ recordType: 'Account', dealName: null, noDeal: true })).toBe(true)
  })
  it('refuses a demo with no deal of any kind', () => {
    expect(demoHasDeal({ recordType: 'Account', dealName: '   ', noDeal: false })).toBe(false)
    expect(demoHasDeal({ recordType: null, dealName: null, noDeal: false })).toBe(false)
  })
})
