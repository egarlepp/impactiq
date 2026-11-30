import { describe, it, expect } from 'vitest'
import { cleanDoSteps, cleanLines, isStepRole, summarizeDemoSteps } from './demoSteps.js'

describe('demo step helpers', () => {
  it('drops blank lines and trims the rest', () => {
    expect(cleanLines(['  Open with the problem ', '', '   ', 'Show the fix'])).toEqual(['Open with the problem', 'Show the fix'])
  })

  it('drops do steps with no action and fills missing details', () => {
    expect(cleanDoSteps([{ action: ' Open Policies ', nav: ' Settings ' }, { action: '  ', tip: 'ignored' }]))
      .toEqual([{ action: 'Open Policies', nav: 'Settings', tip: '' }])
  })

  it('knows the three roles', () => {
    expect(isStepRole('opening')).toBe(true)
    expect(isStepRole('core')).toBe(true)
    expect(isStepRole('intro')).toBe(false)
    expect(isStepRole(null)).toBe(false)
  })

  it('adds up a product\'s steps', () => {
    expect(summarizeDemoSteps([
      { durationMinutes: 3, optional: false, role: 'opening' },
      { durationMinutes: 10, optional: false, role: 'core' },
      { durationMinutes: 8, optional: true, role: 'core' },
      { durationMinutes: 2, optional: false, role: 'closing' },
    ])).toEqual({ count: 4, totalMinutes: 23, requiredMinutes: 15, openings: 1, closings: 1 })
    expect(summarizeDemoSteps([])).toEqual({ count: 0, totalMinutes: 0, requiredMinutes: 0, openings: 0, closings: 0 })
  })
})
