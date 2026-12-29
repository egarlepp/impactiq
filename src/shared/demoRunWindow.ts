// The presenter view's two extra windows (docs/demos.md, phase 4):
//
// - Its own window (two or more monitors): /demos/:id/run?window=popout, a
//   normal browser window with no sidebar or header. Only one window presents
//   a demo at a time, so the two talk over a BroadcastChannel and the page
//   that opened it steps aside until it closes.
// - A floating window (one monitor): a small always-on-top window drawn by
//   the presenter view itself (Document Picture-in-Picture, Chrome and Edge).

export const RUN_WINDOW_PARAM = 'window'
export const RUN_WINDOW_POPOUT = 'popout'

/** Asks the own window to open on a rehearsal (src/shared/demoRehearsal.ts) instead of the demo's run. */
export const RUN_REHEARSE_PARAM = 'rehearse'

export const isRunPopOut = (search: URLSearchParams): boolean => search.get(RUN_WINDOW_PARAM) === RUN_WINDOW_POPOUT

export const isRunRehearsal = (search: URLSearchParams): boolean => search.get(RUN_REHEARSE_PARAM) === '1'

export const runPopOutUrl = (demoId: string, rehearse = false): string =>
  `/demos/${encodeURIComponent(demoId)}/run?${RUN_WINDOW_PARAM}=${RUN_WINDOW_POPOUT}${rehearse ? `&${RUN_REHEARSE_PARAM}=1` : ''}`

/** One name per demo, so asking twice brings the same window back instead of opening a second. */
export const runWindowName = (demoId: string): string => `impactiq-demo-run-${demoId}`

export const runChannelName = (demoId: string): string => `impactiq-demo-run:${demoId}`

/**
 * What the two windows say to each other:
 * - `who`: a page asks whether another window is presenting.
 * - `here`: the own window says it is presenting (on opening, when asked, and every few seconds).
 * - `rehearsing`: the same as `here`, for a rehearsal.
 * - `closed`: the own window is going away; the run is saved.
 * - `takeover`: the opening page asks the own window to save and close.
 * - `ended`: the demo was ended in the own window.
 * - `ack`: the opening page heard `ended` and shows the review.
 */
export const RUN_WINDOW_MESSAGES = ['who', 'here', 'rehearsing', 'closed', 'takeover', 'ended', 'ack'] as const
export type RunWindowMessage = (typeof RUN_WINDOW_MESSAGES)[number]

export function readRunWindowMessage(data: unknown): RunWindowMessage | null {
  const type = typeof data === 'object' && data !== null ? (data as { type?: unknown }).type : null
  return typeof type === 'string' && (RUN_WINDOW_MESSAGES as readonly string[]).includes(type) ? (type as RunWindowMessage) : null
}

/** How often the own window says it is presenting, and how long a silence means it is gone. */
export const RUN_WINDOW_BEAT_MS = 2_000
export const RUN_WINDOW_SILENCE_MS = 7_000

/** Whether a window last heard from at `lastHeard` still counts as presenting. */
export const runWindowAlive = (lastHeard: number | null, now: number): boolean => lastHeard !== null && now - lastHeard < RUN_WINDOW_SILENCE_MS
