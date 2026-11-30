import { describe, expect, it } from 'vitest'
import { DEFAULT_DEMOS_SETTINGS, cleanResonatedOptions, isDemoReviewStale, isProductDemoStatus, normalizeDemosSettings } from './demos.js'

describe('normalizeDemosSettings', () => {
  it('is off until an admin turns it on', () => {
    expect(DEFAULT_DEMOS_SETTINGS.enabled).toBe(false)
    expect(normalizeDemosSettings(null)).toEqual({ enabled: false })
    expect(normalizeDemosSettings({ enabled: 'yes' })).toEqual({ enabled: false })
    expect(normalizeDemosSettings({ enabled: true, other: 1 })).toEqual({ enabled: true })
  })
})

describe('isProductDemoStatus', () => {
  it('accepts only the three statuses', () => {
    expect(isProductDemoStatus('published')).toBe(true)
    expect(isProductDemoStatus('archived')).toBe(false)
    expect(isProductDemoStatus(null)).toBe(false)
  })
})

describe('isDemoReviewStale', () => {
  const now = new Date('2026-12-01T00:00:00Z')
  it('flags content never reviewed or reviewed over 180 days ago', () => {
    expect(isDemoReviewStale(null, now)).toBe(true)
    expect(isDemoReviewStale('not a date', now)).toBe(true)
    expect(isDemoReviewStale('2026-05-01T00:00:00Z', now)).toBe(true)
    expect(isDemoReviewStale('2026-11-01T00:00:00Z', now)).toBe(false)
  })
})

describe('cleanResonatedOptions', () => {
  it('trims, and drops blanks and repeats', () => {
    expect(cleanResonatedOptions([' Fast setup ', '', 'fast setup', 'Reports'])).toEqual(['Fast setup', 'Reports'])
  })
})
