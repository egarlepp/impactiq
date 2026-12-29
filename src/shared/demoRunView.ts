// How the presenter view is laid out (v1.636.0): the color of each use case, which sections of the Demo Walkthrough
// are open, and where the presenter wants their notes. The two choices are kept in the browser, never on the server.

/** A use case's color in the presenter view (`run-tone-N` in index.css); 0 is for steps in no use case. */
export type RunTone = 0 | 1 | 2 | 3 | 4

/** One color per use case in the order they come up. A use case that comes back later keeps its color. */
export function runTones(groups: readonly { useCase: { id: string } | null }[]): Map<string, RunTone> {
  const tones = new Map<string, RunTone>()
  for (const { useCase } of groups) {
    if (useCase && !tones.has(useCase.id)) tones.set(useCase.id, ((tones.size % 4) + 1) as RunTone)
  }
  return tones
}

/** `current` opens the section being presented and folds the others; `all` keeps every step in view. */
export type WalkthroughView = 'current' | 'all'
export const WALKTHROUGH_STORAGE_KEY = 'impactiq.demoRun.walkthrough'
export const readWalkthroughView = (stored: string | null): WalkthroughView => (stored === 'all' ? 'all' : 'current')

/** Where the presenter view opens when the demo starts: this page, its own window, or a floating window over the shared screen. */
export const NOTES_PLACES = ['page', 'window', 'floating'] as const
export type NotesPlace = (typeof NOTES_PLACES)[number]
export const NOTES_PLACE_STORAGE_KEY = 'impactiq.demoRun.place'
export const readNotesPlace = (stored: string | null): NotesPlace => NOTES_PLACES.find((p) => p === stored) ?? 'page'

/** From this many seconds before the meeting the Green room's clock is amber. */
export const MEETING_SOON_SECONDS = 5 * 60

/**
 * The Green room's meeting clock. `unit` says how it reads: whole days and hours, then hours and minutes, then
 * minutes and seconds in the last hour. Once the meeting has started it counts up, never in seconds.
 */
export interface MeetingClock {
  started: boolean
  unit: 'days' | 'hours' | 'minutes'
  days: number
  hours: number
  minutes: number
  seconds: number
  soon: boolean
}

/** How long until the meeting, or since it started; null for a demo with no meeting time. */
export function meetingClock(scheduledStart: string | null, now: number): MeetingClock | null {
  const start = scheduledStart ? Date.parse(scheduledStart) : NaN
  if (!Number.isFinite(start)) return null
  const started = now >= start
  const total = started ? Math.floor((now - start) / 1000) : Math.ceil((start - now) / 1000)
  return {
    started,
    unit: total >= 86_400 ? 'days' : total >= 3_600 ? 'hours' : 'minutes',
    days: Math.floor(total / 86_400),
    hours: Math.floor(total / 3_600) % 24,
    minutes: Math.floor(total / 60) % 60,
    seconds: total % 60,
    soon: !started && total <= MEETING_SOON_SECONDS,
  }
}

/** Whether this address is the presenter view, which hides the page header and folds the sidebar. */
export const isRunPath = (pathname: string): boolean => /^\/demos\/[^/]+\/run\/?$/.test(pathname)
