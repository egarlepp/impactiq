import { contrastRatio } from './readableText.js'

// The colors of Plan a Demo's four phases (v1.612.0). A theme names one set (app_themes.colors.demoPhaseColors);
// a theme that names none uses Bright. Every hue is dark enough for white text in light mode and light enough for
// PHASE_INK in dark mode, since the current phase's number sits on it. Green stays out of Bright: it reads as "done".

export const DEMO_PHASE_COLOR_SETS = ['bright', 'ocean', 'sunset', 'theme'] as const
export type DemoPhaseColorSet = (typeof DEMO_PHASE_COLOR_SETS)[number]
export const DEFAULT_DEMO_PHASE_COLORS: DemoPhaseColorSet = 'bright'

export interface PhaseColor { light: string; dark: string }

/** Number color on a phase's solid chip in dark mode (white in light mode). */
export const PHASE_INK = '#0b1220'
const WHITE = '#ffffff'
const MIN_CONTRAST = 4.5

const FIXED_SETS: Record<Exclude<DemoPhaseColorSet, 'theme'>, readonly PhaseColor[]> = {
  bright: [{ light: '#0369a1', dark: '#38bdf8' }, { light: '#6d28d9', dark: '#a78bfa' }, { light: '#be185d', dark: '#f472b6' }, { light: '#b45309', dark: '#fbbf24' }],
  ocean: [{ light: '#0e7490', dark: '#22d3ee' }, { light: '#1d4ed8', dark: '#60a5fa' }, { light: '#4338ca', dark: '#a5b4fc' }, { light: '#0f766e', dark: '#2dd4bf' }],
  sunset: [{ light: '#a16207', dark: '#facc15' }, { light: '#c2410c', dark: '#fb923c' }, { light: '#be185d', dark: '#f472b6' }, { light: '#7e22ce', dark: '#c084fc' }],
}

const HEX_RE = /^#[0-9a-f]{6}$/i

/** `share` of `color`, the rest of `other`, as a hex color. */
function mix(color: string, other: string, share: number): string {
  const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16)
  return `#${[1, 3, 5].map((at) => Math.round(part(color, at) * share + part(other, at) * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

/** Four steps from the color toward `toward`, starting where `text` is readable on it. */
function shades(color: string, toward: string, text: string): string[] {
  let first = color.toLowerCase()
  for (let share = 0.95; contrastRatio(first, text) < MIN_CONTRAST && share > 0; share -= 0.05) first = mix(color, toward, share)
  return [1, 0.82, 0.64, 0.46].map((share) => mix(first, toward, share))
}

export function isDemoPhaseColorSet(value: unknown): value is DemoPhaseColorSet {
  return DEMO_PHASE_COLOR_SETS.includes(value as DemoPhaseColorSet)
}

/** The four phases' colors, in order. `theme` makes them from the theme's own primary colors. */
export function demoPhasePalette(set: unknown, primaryLight?: string, primaryDark?: string): readonly PhaseColor[] {
  const chosen = isDemoPhaseColorSet(set) ? set : DEFAULT_DEMO_PHASE_COLORS
  if (chosen !== 'theme') return FIXED_SETS[chosen]
  const light = shades(primaryLight && HEX_RE.test(primaryLight) ? primaryLight : '#2563eb', '#000000', WHITE)
  const dark = shades(primaryDark && HEX_RE.test(primaryDark) ? primaryDark : '#3b82f6', WHITE, PHASE_INK)
  return light.map((l, i) => ({ light: l, dark: dark[i]! }))
}
