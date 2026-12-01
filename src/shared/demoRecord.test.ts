import { describe, it, expect } from 'vitest'
import { cleanDemoRoles, cleanExpectedOutcomes, demoPhase } from './demoRecord.js'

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
})
