import { describe, it, expect } from 'vitest'
import { cleanRunState, formatRunClock, runElapsedSeconds, runPace, runPausedSeconds, summarizeRun } from './demoRun.js'
import { demoIsRunning, demoNeedsReview } from './demoBoard.js'

const t = (minute: number, second = 0) => new Date(2026, 11, 2, 10, minute, second)

describe('demoRun', () => {
  it('cleans a run state: unknown keys, bad ids, blank notes and odd seconds go', () => {
    expect(cleanRunState(null)).toEqual({ currentStepId: null, stepSeconds: {}, skippedStepIds: [], stepNotes: {}, competitorIds: [] })
    expect(cleanRunState({
      currentStepId: 'a', extra: 1,
      stepSeconds: { a: 12.6, b: -4, c: 'x', d: 0, e: 999_999 },
      skippedStepIds: ['b', 'b', 7, ''],
      stepNotes: { a: 'kept', b: '  ', c: 3 },
      competitorIds: 'nope',
    })).toEqual({ currentStepId: 'a', stepSeconds: { a: 13, e: 86_400 }, skippedStepIds: ['b'], stepNotes: { a: 'kept' }, competitorIds: [] })
    expect(cleanRunState({ currentStepId: 'x'.repeat(65) }).currentStepId).toBeNull()
  })

  it('does not count paused time, including a pause still open', () => {
    const run = { startedAt: t(0).toISOString(), endedAt: null, pausedAt: null, pausedSeconds: 60 }
    expect(runElapsedSeconds(run, t(10))).toBe(540)
    const paused = { ...run, pausedAt: t(8).toISOString() }
    expect(runPausedSeconds(paused, t(10))).toBe(180)
    expect(runElapsedSeconds(paused, t(10))).toBe(420)
    expect(runElapsedSeconds({ ...run, endedAt: t(5).toISOString() }, t(30))).toBe(240)
  })

  it('formats the clock and the pace', () => {
    expect([formatRunClock(0), formatRunClock(245), formatRunClock(3729)]).toEqual(['0:00', '4:05', '1:02:09'])
    expect([runPace(100, 5), runPace(280, 5), runPace(301, 5), runPace(50, 0)]).toEqual(['ok', 'close', 'over', 'ok'])
  })

  it('sums up a run against the plan', () => {
    const steps = [{ id: 'a', durationMinutes: 5 }, { id: 'b', durationMinutes: 10 }, { id: 'c', durationMinutes: 5 }, { id: 'd', durationMinutes: 5 }]
    const out = summarizeRun(steps, cleanRunState({ stepSeconds: { a: 200, b: 30, c: 400 }, skippedStepIds: ['b'] }))
    expect([out.shown.map((s) => s.id), out.skipped.map((s) => s.id), out.notReached.map((s) => s.id), out.plannedMinutes]).toEqual([['a', 'c'], ['b'], ['d'], 15])
  })

  it('a run still going is not waiting for a review; an ended one is, whatever the meeting time', () => {
    const base = { status: 'in_progress' as const, scheduledStart: t(0).toISOString(), meetingMinutes: 30 }
    const going = { ...base, runStartedAt: t(0).toISOString(), runEndedAt: null }
    expect(demoNeedsReview(going, t(45))).toBe(false)
    expect(demoIsRunning(going)).toBe(true)
    const ended = { ...going, runEndedAt: t(20).toISOString() }
    expect(demoNeedsReview(ended, t(21))).toBe(true)
    expect(demoIsRunning(ended)).toBe(false)
    expect(demoNeedsReview({ ...ended, status: 'completed' }, t(21))).toBe(false)
    expect(demoNeedsReview({ ...base, status: 'planned' }, t(45))).toBe(true)
  })
})
