import { flagWords } from './demoPlanPage.js'

// How the presenter's Discovery and Stories panels lay out their items (v1.572.0): numbered rows
// that fold open (the default) or one item at a time. The view is the presenter's own choice per
// panel, and the Asked / Told ticks belong to one run; both stay in the browser, never on the server.

export const RUN_FOLD_PANELS = ['discovery', 'stories'] as const
export type RunFoldPanel = (typeof RUN_FOLD_PANELS)[number]

export const RUN_FOLD_VIEWS = ['rows', 'one'] as const
export type RunFoldView = (typeof RUN_FOLD_VIEWS)[number]

export const RUN_FOLD_VIEW_STORAGE_KEY = 'impactiq.demoRun.foldViews'
export const RUN_TICKS_STORAGE_PREFIX = 'impactiq.demoRun.ticks.'

export const isRunFoldPanel = (v: unknown): v is RunFoldPanel => typeof v === 'string' && (RUN_FOLD_PANELS as readonly string[]).includes(v)

/** Each panel's view from what the browser stored; anything missing or unreadable is the rows view. */
export function readFoldViews(stored: string | null): Record<RunFoldPanel, RunFoldView> {
  const views: Record<RunFoldPanel, RunFoldView> = { discovery: 'rows', stories: 'rows' }
  if (stored === null) return views
  try {
    const raw: unknown = JSON.parse(stored)
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return views
    for (const panel of RUN_FOLD_PANELS) {
      const v = (raw as Record<string, unknown>)[panel]
      if (v === 'rows' || v === 'one') views[panel] = v
    }
  } catch {
    // unreadable: the defaults
  }
  return views
}

/** The most ticks kept for one run, so a stored value can't grow without bound. */
export const RUN_TICKS_MAX = 500

/**
 * The ticked items of a run from what the browser stored for the demo. Ticks saved for another run
 * (a different start time) are dropped, so a new run starts with nothing ticked.
 */
export function readRunTicks(stored: string | null, runStartedAt: string | null): string[] {
  if (stored === null || runStartedAt === null) return []
  try {
    const raw: unknown = JSON.parse(stored)
    if (typeof raw !== 'object' || raw === null) return []
    const { run, keys } = raw as { run?: unknown; keys?: unknown }
    if (run !== runStartedAt || !Array.isArray(keys)) return []
    return [...new Set(keys.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 200))].slice(0, RUN_TICKS_MAX)
  } catch {
    return []
  }
}

/** What to store for a run's ticks. */
export function writeRunTicks(runStartedAt: string, keys: readonly string[]): string {
  return JSON.stringify({ run: runStartedAt, keys: [...new Set(keys)].slice(0, RUN_TICKS_MAX) })
}

/** Ticks or unticks one item. */
export function toggleTick(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
}

/**
 * The discovery questions that speak to a step: same product (or All products) and a word of the
 * step's title in the question or in what one of its answers means. The same word matching as the
 * Run Timeline's marks (discoveryStepFlags), never an AI call. Open-ended questions are never matched.
 */
export function discoveryQuestionsForStep(
  step: { productId: string; title: string } | null,
  questions: readonly { id: string; productId: string | null; kind: string; question: string; options: readonly { impactText: string }[] }[],
): Set<string> {
  const ids = new Set<string>()
  if (!step) return ids
  const words = flagWords(step.title)
  if (words.size === 0) return ids
  const names = (text: string) => [...flagWords(text)].some((w) => words.has(w))
  for (const q of questions) {
    if (q.kind === 'open') continue
    if (q.productId !== null && q.productId !== step.productId) continue
    if (names(q.question) || q.options.some((o) => names(o.impactText))) ids.add(q.id)
  }
  return ids
}
