import { DEMO_DEFAULT_MEETING_MINUTES, EMPTY_RUN_STATE, runPausedSeconds, type DemoRun } from './demoRun.js'

// Rehearsing a demo (v1.637.0): the presenter view with a run that only exists on the page. Nothing about it is sent
// to the server, so there is nothing to undo: the demo stays planned, no event goes out, and leaving clears it.

/** Start Rehearsing goes away this long before the meeting, so it can't be clicked instead of Start the Demo. */
export const REHEARSE_UNTIL_MINUTES = 30

/** Whether the meeting is near enough (or past) that only the real demo should be started. */
export function meetingIsNear(scheduledStart: string | null, now: number): boolean {
  const start = scheduledStart ? Date.parse(scheduledStart) : NaN
  return Number.isFinite(start) && start - now <= REHEARSE_UNTIL_MINUTES * 60_000
}

/** Whether Start Rehearsing is offered: always for a demo with no meeting time, else until 30 minutes before it. */
export const canRehearse = (scheduledStart: string | null, now: number): boolean => !meetingIsNear(scheduledStart, now)

/** A run that starts now and lives on the page only. */
export function newRehearsal(meetingMinutes: number | null, now: Date = new Date()): DemoRun {
  return {
    startedAt: now.toISOString(), endedAt: null, pausedAt: null, pausedSeconds: 0, pauseCount: 0, autoEnded: false, autoEndReason: null, presentedSeconds: null,
    meetingMinutes: meetingMinutes ?? DEMO_DEFAULT_MEETING_MINUTES, state: EMPTY_RUN_STATE,
  }
}

/** Pauses or resumes a rehearsal, as the server does for a real run. */
export function toggleRehearsalPause(run: DemoRun, now: Date = new Date()): DemoRun {
  return run.pausedAt
    ? { ...run, pausedAt: null, pausedSeconds: runPausedSeconds(run, now) }
    : { ...run, pausedAt: now.toISOString(), pauseCount: run.pauseCount + 1 }
}
