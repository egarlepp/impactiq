import { describe, it, expect } from 'vitest'
import {
  autoEndPresentedSeconds, cleanAutoEndReason, cleanRunEvents, cleanRunState, DEMO_RUN_EVENTS_MAX, demoPersonKey, formatRunClock, runDeadlineSeconds, runElapsedSeconds, runOverrunDeadline, runPace,
  runPausedSeconds, runSignal, runTimeline, summarizeRun,
} from './demoRun.js'
import { demoIsRunning, demoNeedsReview } from './demoBoard.js'

const t = (minute: number, second = 0) => new Date(2026, 11, 2, 10, minute, second)

describe('demoRun', () => {
  it('ends a live run 2 hours after the meeting, counted from the later of its scheduled start and the run start (v1.565.0)', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 8, h))
    expect(runOverrunDeadline({ scheduledStart: at(10), meetingMinutes: 30, runStartedAt: at(10) }).toISOString()).toBe('2026-12-08T12:30:00.000Z')
    expect(runOverrunDeadline({ scheduledStart: at(10), meetingMinutes: 60, runStartedAt: at(12) }).toISOString()).toBe('2026-12-08T15:00:00.000Z')
    expect(runOverrunDeadline({ scheduledStart: null, meetingMinutes: null, runStartedAt: at(9).toISOString() }).toISOString()).toBe('2026-12-08T12:00:00.000Z')
  })

  it('counts at most the meeting as presented after an automatic end, and that figure wins once ended', () => {
    expect(autoEndPresentedSeconds(5000, 30)).toBe(1800)
    expect(autoEndPresentedSeconds(900, 30)).toBe(900)
    expect(autoEndPresentedSeconds(9000, null)).toBe(3600)
    expect(autoEndPresentedSeconds(-5, 30)).toBe(0)
    expect(cleanAutoEndReason('overran')).toBe('overran')
    expect(cleanAutoEndReason('other')).toBeNull()
    const run = { startedAt: t(0).toISOString(), endedAt: t(50).toISOString(), pausedAt: null, pausedSeconds: 0 }
    expect(runElapsedSeconds(run)).toBe(3000)
    expect(runElapsedSeconds({ ...run, presentedSeconds: 1800 })).toBe(1800)
    expect(runElapsedSeconds({ ...run, endedAt: null, presentedSeconds: 1800 }, t(10))).toBe(600)
  })

  it('cleans a run state: unknown keys, bad ids, blank notes and odd seconds go', () => {
    expect(cleanRunState(null)).toEqual({ currentStepId: null, stepSeconds: {}, skippedStepIds: [], stepNotes: {}, competitorIds: [], events: [], absentPeople: [] })
    expect(cleanRunState({
      currentStepId: 'a', extra: 1,
      stepSeconds: { a: 12.6, b: -4, c: 'x', d: 0, e: 999_999 },
      skippedStepIds: ['b', 'b', 7, ''],
      stepNotes: { a: 'kept', b: '  ', c: 3 },
      competitorIds: 'nope',
    })).toEqual({ currentStepId: 'a', stepSeconds: { a: 13, e: 86_400 }, skippedStepIds: ['b'], stepNotes: { a: 'kept' }, competitorIds: [], events: [], absentPeople: [] })
    expect(cleanRunState({ currentStepId: 'x'.repeat(65) }).currentStepId).toBeNull()
  })

  it('keeps a run\'s timeline events and absent people clean (v1.569.0)', () => {
    const iso = (minute: number, second = 0) => t(minute, second).toISOString()
    expect(cleanRunEvents('nope')).toEqual([])
    expect(cleanRunEvents([
      { at: iso(5), kind: 'pause' }, { at: iso(1), kind: 'step', stepId: 'a' }, { at: iso(2), kind: 'step' }, { at: 'when', kind: 'resume' }, { at: iso(3), kind: 'jump' }, null,
      { at: iso(6), kind: 'resume', stepId: 'ignored' },
    ])).toEqual([{ at: iso(1), kind: 'step', stepId: 'a' }, { at: iso(5), kind: 'pause' }, { at: iso(6), kind: 'resume' }])
    expect(cleanRunEvents(Array.from({ length: DEMO_RUN_EVENTS_MAX + 20 }, () => ({ at: iso(1), kind: 'pause' })))).toHaveLength(DEMO_RUN_EVENTS_MAX)
    expect(cleanRunState({ absentPeople: ['customer:dana lee', 'customer:dana lee', 7, '', 'x'.repeat(161)] }).absentPeople).toEqual(['customer:dana lee'])
    expect(demoPersonKey('customer', '  Dana LEE ')).toBe('customer:dana lee')
    expect(demoPersonKey('partner', 'Dana Lee')).not.toBe(demoPersonKey('customer', 'Dana Lee'))
  })

  it('counts the time signals to the plan plus the pauses, or to the meeting\'s end when that is sooner (v1.569.0)', () => {
    const startedAt = t(0)
    expect(runDeadlineSeconds({ startedAt, plannedMinutes: 30, pausedSeconds: 0, scheduledStart: null, meetingMinutes: null })).toBe(1800)
    expect(runDeadlineSeconds({ startedAt, plannedMinutes: 30, pausedSeconds: 90, scheduledStart: null, meetingMinutes: null })).toBe(1890)
    // The meeting began 10 minutes before the run and lasts 30: 20 minutes are left of it, less than the plan.
    expect(runDeadlineSeconds({ startedAt: t(10), plannedMinutes: 30, pausedSeconds: 0, scheduledStart: t(0), meetingMinutes: 30 })).toBe(1200)
    // A meeting already over when the run starts says nothing, and one with no length counts 60 minutes.
    expect(runDeadlineSeconds({ startedAt: t(50), plannedMinutes: 30, pausedSeconds: 0, scheduledStart: t(0), meetingMinutes: 30 })).toBe(1800)
    expect(runDeadlineSeconds({ startedAt, plannedMinutes: 90, pausedSeconds: 0, scheduledStart: t(0), meetingMinutes: null })).toBe(3600)

    expect(runSignal(601, 1800)).toBeNull()
    expect(runSignal(600, 1800)).toBe('ten')
    expect(runSignal(300, 1800)).toBe('five')
    expect(runSignal(-40, 1800)).toBe('five')
    // A short run has no warning longer than half of it.
    expect(runSignal(500, 900)).toBeNull()
    expect(runSignal(290, 900)).toBe('five')
    expect(runSignal(100, 500)).toBeNull()
  })

  it('lays a run out as stretches and dots from its events (v1.569.0)', () => {
    const iso = (minute: number, second = 0) => t(minute, second).toISOString()
    const run = (events: { at: string; kind: 'step' | 'pause' | 'resume'; stepId?: string }[], endedAt: string | null = null) => ({ startedAt: iso(0), endedAt, state: { events } })
    // No events (a run from before the timeline): one stretch on no step, no dots.
    expect(runTimeline(run([]), t(10))).toEqual({ spans: [{ kind: 'step', stepId: null, from: 0, to: 600 }], marks: [], total: 600 })

    const tl = runTimeline(run([
      { at: iso(0, 1), kind: 'step', stepId: 'a' },
      { at: iso(3), kind: 'step', stepId: 'b' },
      { at: iso(3, 30), kind: 'step', stepId: 'b' },
      { at: iso(5), kind: 'pause' },
      { at: iso(5, 30), kind: 'pause' },
      { at: iso(6), kind: 'resume' },
      { at: iso(8), kind: 'step', stepId: 'c' },
    ]), t(10))
    expect(tl.total).toBe(600)
    // The step the run opened on is no dot; a move to the step already on screen is none either.
    expect(tl.marks).toEqual([
      { kind: 'step', at: 180, stepId: 'b' }, { kind: 'pause', at: 300, stepId: null }, { kind: 'resume', at: 360, stepId: null }, { kind: 'step', at: 480, stepId: 'c' },
    ])
    expect(tl.spans).toEqual([
      { kind: 'step', stepId: 'a', from: 0, to: 180 }, { kind: 'step', stepId: 'b', from: 180, to: 300 }, { kind: 'pause', stepId: null, from: 300, to: 360 },
      { kind: 'step', stepId: 'b', from: 360, to: 480 }, { kind: 'step', stepId: 'c', from: 480, to: 600 },
    ])
    // A pause still open runs to now; an ended run stops at its end, and events past it are held to it.
    expect(runTimeline(run([{ at: iso(0), kind: 'step', stepId: 'a' }, { at: iso(4), kind: 'pause' }]), t(9)).spans.at(-1)).toEqual({ kind: 'pause', stepId: null, from: 240, to: 540 })
    expect(runTimeline(run([{ at: iso(0), kind: 'step', stepId: 'a' }, { at: iso(30), kind: 'step', stepId: 'b' }], iso(20)), t(50))).toMatchObject({ total: 1200, spans: [{ stepId: 'a', from: 0, to: 1200 }] })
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
