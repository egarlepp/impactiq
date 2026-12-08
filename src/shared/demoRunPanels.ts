// The presenter view's tools (v1.569.0): the panels on the icon dock. A panel
// is pinned beside the step or opens as a drawer over it. Which ones are pinned
// is the presenter's own choice, kept in the browser, never on the server.

export const RUN_PANEL_KEYS = ['rescue', 'objections', 'competitors', 'discovery', 'value', 'stories', 'questions'] as const
export type RunPanelKey = (typeof RUN_PANEL_KEYS)[number]

/** The panels pinned the first time: the two a presenter reaches for most. */
export const DEFAULT_PINNED_PANELS: readonly RunPanelKey[] = ['rescue', 'discovery']

/** The most panels pinned at once, so the column beside the step stays readable. */
export const RUN_PINNED_MAX = 4

export const RUN_PINS_STORAGE_KEY = 'impactiq.demoRun.pins'

const isPanel = (v: unknown): v is RunPanelKey => typeof v === 'string' && (RUN_PANEL_KEYS as readonly string[]).includes(v)

/**
 * The pinned panels from what the browser stored: the JSON list as saved, known panels only, each once, at most
 * RUN_PINNED_MAX. Nothing stored (or something unreadable) gives the defaults; an empty list stays empty.
 */
export function readPinnedPanels(stored: string | null): RunPanelKey[] {
  if (stored === null) return [...DEFAULT_PINNED_PANELS]
  try {
    const raw: unknown = JSON.parse(stored)
    if (!Array.isArray(raw)) return [...DEFAULT_PINNED_PANELS]
    return [...new Set(raw.filter(isPanel))].slice(0, RUN_PINNED_MAX)
  } catch {
    return [...DEFAULT_PINNED_PANELS]
  }
}

/** Pins or unpins a panel. Pinning past RUN_PINNED_MAX drops the one pinned longest. */
export function togglePinnedPanel(pinned: readonly RunPanelKey[], panel: RunPanelKey): RunPanelKey[] {
  if (pinned.includes(panel)) return pinned.filter((p) => p !== panel)
  return [...pinned, panel].slice(-RUN_PINNED_MAX)
}
