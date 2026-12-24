import { describe, expect, it } from 'vitest'
import { DEMO_PHASE_COLOR_SETS, PHASE_INK, demoPhasePalette } from './demoPhaseColors.js'
import { contrastRatio } from './readableText.js'

describe('demoPhasePalette', () => {
  it('gives four different, readable colors for every set, whatever the theme primary', () => {
    for (const set of DEMO_PHASE_COLOR_SETS) {
      for (const [light, dark] of [['#2563EB', '#3B82F6'], ['#F3F4F6', '#111827'], ['#0F172A', '#E5E7EB'], ['#FACC15', '#7F1D1D'], ['#000000', '#FFFFFF']] as const) {
        const colors = demoPhasePalette(set, light, dark)
        expect(colors).toHaveLength(4)
        for (const c of colors) {
          expect(contrastRatio(c.light, '#ffffff')).toBeGreaterThanOrEqual(4.5)
          expect(contrastRatio(c.dark, PHASE_INK)).toBeGreaterThanOrEqual(4.5)
        }
      }
      expect(new Set(demoPhasePalette(set, '#2563EB', '#3B82F6').map((c) => c.light)).size).toBe(4)
      expect(new Set(demoPhasePalette(set, '#2563EB', '#3B82F6').map((c) => c.dark)).size).toBe(4)
    }
  })

  it('falls back to Bright for an unknown set and to blue for a primary that is not a hex color', () => {
    expect(demoPhasePalette(undefined)).toEqual(demoPhasePalette('bright'))
    expect(demoPhasePalette('neon')).toEqual(demoPhasePalette('bright'))
    expect(demoPhasePalette('theme', 'rebeccapurple', '')).toEqual(demoPhasePalette('theme', '#2563eb', '#3b82f6'))
  })
})
