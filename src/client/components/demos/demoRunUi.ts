import type { RunPace, RunSignal } from '../../../shared/demoRun.js'
import type { RunTone } from '../../../shared/demoRunView.js'

// Classes shared by the Green room and the presenter view.

/** The stage: the theme color mixed into near-black, the same in light and dark mode but for the mix. */
export const STAGE_BG = 'bg-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_22%,#0b1220)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_14%,#030712)]'
export const STAGE_PACE: Record<RunPace, string> = { ok: 'text-white', close: 'text-amber-300', over: 'text-red-300' }
export const STAGE_OUTLINE = 'border-white/30 text-white hover:bg-white/10 hover:text-white dark:border-white/30 dark:text-white dark:hover:bg-white/10 dark:hover:text-white focus-visible:ring-white focus-visible:ring-offset-0'
export const STAGE_ON = 'border-white bg-white/20'

export const SIGNAL_RING: Record<RunSignal, string> = { ten: 'ring-4 ring-inset ring-amber-400', five: 'ring-4 ring-inset ring-red-500' }

const TONE = ['run-tone-0', 'run-tone-1', 'run-tone-2', 'run-tone-3', 'run-tone-4'] as const
/** Sets a use case's color values (`--run-*` in index.css) on an element. */
export const toneClass = (tone: RunTone): string => TONE[tone]
