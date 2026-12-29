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

/** How far away a meeting still counts as "about to start", in minutes. */
export const MEETING_SOON_MINUTES = 120

export type MeetingCountdown = { kind: 'in' | 'ago'; minutes: number } | { kind: 'now' } | { kind: 'date' }

/** What to say about the meeting's start before the demo begins; null for a demo with no meeting time. */
export function meetingCountdown(scheduledStart: string | null, meetingMinutes: number | null, now: number): MeetingCountdown | null {
  const start = scheduledStart ? Date.parse(scheduledStart) : NaN
  if (!Number.isFinite(start)) return null
  const minutes = Math.round((start - now) / 60_000)
  if (minutes === 0) return { kind: 'now' }
  if (minutes > 0) return minutes <= MEETING_SOON_MINUTES ? { kind: 'in', minutes } : { kind: 'date' }
  return -minutes <= (meetingMinutes ?? 60) ? { kind: 'ago', minutes: -minutes } : { kind: 'date' }
}

/** Whether this address is the presenter view, which hides the page header and folds the sidebar. */
export const isRunPath = (pathname: string): boolean => /^\/demos\/[^/]+\/run\/?$/.test(pathname)
