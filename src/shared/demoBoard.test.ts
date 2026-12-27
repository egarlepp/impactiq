import { describe, it, expect } from 'vitest'
import { demoBoardColumn, demoCardIsDone, demoCardStage, demoCardStatus, demoMeetingEnd, demoStartState, firstDemoByDate, demoMetrics, demoNeedsReview, demosInWeek, groupDemosByDate, groupDemosByStatus, lastDemoWeek, nextDemoWeek, nextQuarterBounds, previousQuarterBounds, quarterBounds, demoLiveState, runningDemos, weekBounds } from './demoBoard.js'
import { cleanFollowUps, cleanReviewPick, demoReviewLine, followUpProgress, groupFollowUps } from './demoReview.js'
import type { DemoPipeline, DemoSummary } from './demoRecord.js'

// Wednesday 2 December 2026, 10:00 local time.
const now = new Date(2026, 11, 2, 10, 0)
const at = (day: number, hour: number, month = 11) => new Date(2026, month, day, hour, 0).toISOString()
type D = Pick<DemoSummary, 'id' | 'status' | 'scheduledStart' | 'meetingMinutes' | 'reviewedAt' | 'effortHours' | 'createdAt'>
const demo = (id: string, scheduledStart: string | null, extra: Partial<D> = {}): D =>
  ({ id, status: 'planned', scheduledStart, meetingMinutes: 60, reviewedAt: null, effortHours: null, createdAt: at(1, 8), ...extra })

const list: D[] = [
  demo('soon', at(2, 10)), // starts now
  demo('later-today', at(2, 15)),
  demo('friday', at(4, 9), { meetingMinutes: 90 }),
  demo('monday-ended', at(30, 9, 10), { effortHours: 2 }), // Mon 30 Nov: this week, needs review
  demo('next-week', at(8, 9)),
  demo('no-time', null),
  demo('october', at(20, 9, 9), { status: 'completed', reviewedAt: new Date(2026, 11, 2, 8, 0).toISOString(), meetingMinutes: 30 }),
  demo('dropped', at(1, 9), { status: 'abandoned' }),
]

const months = (list: { monthStart: number; demos: D[] }[]) =>
  list.map((m) => { const d = new Date(m.monthStart); return [`${d.getFullYear()}-${d.getMonth() + 1}`, m.demos.map((x) => x.id)] })

describe('demoBoard', () => {
  it('needs review once the meeting ended with no review', () => {
    expect(list.filter((d) => demoNeedsReview(d, now)).map((d) => d.id)).toEqual(['monday-ended'])
  })

  it('groups by date: today, the rest of this week, the quarter by month, everything else', () => {
    const g = groupDemosByDate(list, now)
    expect(g.today.map((d) => d.id)).toEqual(['soon', 'later-today'])
    expect(g.week.map((d) => d.id)).toEqual(['monday-ended', 'dropped', 'friday'])
    // The rest of the quarter by month, the current month first; no time has its own group.
    expect(g.quarter.map((m) => [new Date(m.monthStart).getMonth(), m.demos.map((d) => d.id)])).toEqual([[11, ['next-week']], [9, ['october']]])
    expect(months(g.noTime)).toEqual([['2026-12', ['no-time']]])
    // A fiscal year starting in November: October belongs to the quarter before.
    const fiscal = groupDemosByDate(list, now, { mode: 'fiscal', startMonth: 11 })
    expect(fiscal.quarter.map((m) => m.demos.map((d) => d.id))).toEqual([['next-week']])
    expect(months(fiscal.previous)).toEqual([['2026-10', ['october']]])
    const week = weekBounds(now)
    expect([new Date(week.start).getDay(), (week.end - week.start) / 86_400_000]).toEqual([1, 7])
  })

  it('splits every other quarter by month, and loses no demo', () => {
    const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime()
    expect(previousQuarterBounds(now)).toEqual({ start: day(2026, 6, 1), end: day(2026, 9, 1) })
    expect(nextQuarterBounds(now)).toEqual({ start: day(2027, 0, 1), end: day(2027, 3, 1) })
    // Fiscal year from February: this quarter is Nov-Jan, the one before Aug-Oct, the next Feb-Apr.
    const feb = { mode: 'fiscal', startMonth: 2 } as const
    expect(previousQuarterBounds(now, feb)).toEqual({ start: day(2026, 7, 1), end: day(2026, 10, 1) })
    expect(nextQuarterBounds(now, feb)).toEqual({ start: day(2027, 1, 1), end: day(2027, 4, 1) })
    const on = (y: number, m: number, d: number) => new Date(y, m, d, 9, 0).toISOString()
    const more: D[] = [
      ...list,
      demo('august', on(2026, 7, 10), { status: 'completed' }),
      demo('july', on(2026, 6, 10), { status: 'completed' }),
      demo('june', on(2026, 5, 10), { status: 'completed' }),
      demo('june-unreviewed', on(2026, 5, 11)),
      demo('june-2025', on(2025, 5, 11), { status: 'completed' }),
      demo('february', on(2027, 1, 3)),
      demo('january', on(2027, 0, 20)),
      demo('april', on(2027, 3, 1)),
      demo('no-time-old', null, { createdAt: on(2026, 9, 5) }),
    ]
    const g = groupDemosByDate(more, now)
    expect(months(g.next)).toEqual([['2027-1', ['january']], ['2027-2', ['february']]])
    expect(months(g.later)).toEqual([['2027-4', ['april']]])
    expect(months(g.previous)).toEqual([['2026-8', ['august']], ['2026-7', ['july']]])
    // The same month of two years stays apart.
    expect(months(g.past)).toEqual([['2026-6', ['june-unreviewed', 'june']], ['2025-6', ['june-2025']]])
    // No meeting time: by the month the demo was created.
    expect(months(g.noTime)).toEqual([['2026-12', ['no-time']], ['2026-10', ['no-time-old']]])
    const grouped = [g.quarter, g.next, g.later, g.previous, g.past, g.noTime].flat().flatMap((m) => m.demos)
    expect([...g.today, ...g.week, ...grouped].map((d) => d.id).sort()).toEqual(more.map((d) => d.id).sort())
    expect(months(groupDemosByDate(more, now, feb).next)).toEqual([['2027-2', ['february']], ['2027-4', ['april']]])
  })

  it('steps week by week, to the last week with a demo', () => {
    const on = (y: number, m: number, d: number, h = 9) => new Date(y, m, d, h, 0).toISOString()
    // Weeks from Wed 2 Dec: 1 (Mon 7 to Sun 13 Dec), 4 (28 Dec to 3 Jan, over the year's end) and 17 (after the clocks change).
    const more = [...list, demo('new-year', on(2027, 0, 2)), demo('dec-28', on(2026, 11, 28, 0)), demo('spring', on(2027, 2, 31))]
    expect(demosInWeek(more, 1, now).demos.map((d) => d.id)).toEqual(['next-week'])
    const turn = demosInWeek(more, 4, now)
    expect(turn.demos.map((d) => d.id)).toEqual(['dec-28', 'new-year'])
    expect([turn.start, turn.end]).toEqual([new Date(2026, 11, 28).getTime(), new Date(2027, 0, 4).getTime()])
    expect(demosInWeek(more, 2, now).demos).toEqual([])
    expect([0, 1, 2, 4, 17].map((w) => nextDemoWeek(more, w, now))).toEqual([1, 4, 4, 17, null])
    expect(lastDemoWeek(more, now)).toBe(17)
    // Past demos and demos with no time never count as ahead.
    expect(lastDemoWeek([demo('no-time', null), demo('past', on(2026, 9, 1))], now)).toBe(0)
    expect(lastDemoWeek([], now)).toBe(0)
  })

  it('opens the first demo the list shows', () => {
    expect(firstDemoByDate(list, now)?.id).toBe('soon')
    expect(firstDemoByDate([demo('no-time', null), demo('january', new Date(2027, 0, 20).toISOString())], now)?.id).toBe('january')
    expect(firstDemoByDate([], now)).toBeNull()
  })

  it('groups by status', () => {
    const g = groupDemosByStatus(list, now)
    expect(g.upcoming.map((d) => d.id)).toEqual(['soon', 'later-today', 'friday', 'next-week', 'no-time'])
    expect(g.needs_review.map((d) => d.id)).toEqual(['monday-ended'])
    expect(g.past.map((d) => d.id)).toEqual(['dropped', 'october'])
  })

  it('puts each demo in a board column', () => {
    expect(list.map((d) => demoBoardColumn(d, now))).toEqual(['ready', 'ready', 'planning', 'needs_review', 'planning', 'planning', 'reviewed', 'reviewed'])
  })

  it('works out the metric cards', () => {
    expect(demoMetrics(list, now)).toEqual({
      upcoming: 5, minutesToNext: 0, needsReview: 1, completedToday: 1,
      // This week: soon 1 + later-today 1 + friday 1.5 + monday-ended 2 (logged effort); the abandoned one is left out.
      hoursThisWeek: 5.5,
      pipelineThisWeek: 0,
      impactedThisMonth: 0,
      lostThisMonth: 0,
      // The quarter also has next-week (1) and October's (0.5).
      quarterDemos: 6, quarterHours: 7,
    })
    expect(demoMetrics([demo('x', null)], now).minutesToNext).toBeNull()
    expect(demoMetrics([demo('x', at(2, 12))], now).minutesToNext).toBe(120)
  })

  it('counts each open Opportunity once in the week\'s pipeline, for demos done only', () => {
    const open = (acv: number, key: string) => ({ acv, key, stage: 'open' as const, closeDate: null })
    const done = (id: string, extra: Record<string, unknown> = {}) => ({ ...demo(id, at(30, 9, 10)), disposition: null, pipeline: open(180000, 'acme'), ...extra })
    expect(demoMetrics([
      done('a'),
      done('b', { pipeline: open(200000, 'acme') }), // the same Opportunity: its highest ACV, once
      done('c', { pipeline: open(50000, 'beta'), status: 'completed', disposition: 'completed' }),
      done('no-show', { pipeline: open(9000, 'gamma'), status: 'completed', disposition: 'no_show' }),
      done('dropped', { pipeline: open(7000, 'delta'), status: 'abandoned' }),
      done('none', { pipeline: null }),
      done('won', { pipeline: { acv: 11000, key: 'won', stage: 'won', closeDate: '2026-12-01' } }), // closed won: not pipeline
      done('lost', { pipeline: { acv: 12000, key: 'lost', stage: 'lost', closeDate: '2026-11-20' } }), // closed lost (Cancelled and Duplicate never get a pipeline)
      { ...demo('friday', at(4, 9)), disposition: null, pipeline: open(4000, 'later') }, // not held yet
      { ...demo('october', at(20, 9, 9)), disposition: null, pipeline: open(3000, 'old') }, // another week
    ], now).pipelineThisWeek).toBe(250000)
  })

  it('counts Impacted ACV: Opportunities with a demo done that closed won this month, each once, and lost beside it', () => {
    const won = (acv: number, key: string, closeDate: string | null) => ({ acv, key, stage: 'won' as const, closeDate })
    const done = (id: string, start: string, pipeline: DemoPipeline, extra: Record<string, unknown> = {}) => ({ ...demo(id, start), disposition: null, pipeline, ...extra })
    const list = [
      done('september', at(10, 9, 8), won(100000, 'acme', '2026-12-01')), // demo in September, closed won this month
      done('again', at(1, 9), won(120000, 'acme', '2026-12-01')), // the same Opportunity: its highest ACV, once
      done('beta', at(30, 9, 10), won(40000, 'beta', '2026-12-31')),
      done('november-close', at(30, 9, 10), won(70000, 'gamma', '2026-11-30')), // closed won last month
      done('no-date', at(30, 9, 10), won(8000, 'delta', null)),
      done('lost', at(30, 9, 10), { acv: 6000, key: 'lost', stage: 'lost', closeDate: '2026-12-01' }),
      done('open', at(30, 9, 10), { acv: 5000, key: 'open', stage: 'open', closeDate: '2026-12-20' }),
      done('no-show', at(30, 9, 10), won(9000, 'eta', '2026-12-01'), { status: 'completed', disposition: 'no_show' }),
      done('dropped', at(30, 9, 10), won(7000, 'theta', '2026-12-01'), { status: 'abandoned' }),
      done('not-held', at(4, 9), won(3000, 'iota', '2026-12-01')), // the demo has not happened yet
    ]
    const m = demoMetrics(list, now)
    expect(m.impactedThisMonth).toBe(160000)
    expect(m.lostThisMonth).toBe(6000)
  })
})

describe('demoReview', () => {
  it('cleans follow-ups', () => {
    expect(cleanFollowUps([
      { id: 'a', text: '  Send it ', done: false, due: '2026-12-04' },
      { id: 'a', text: 'Repeat', done: false, due: null },
      { id: 'b', text: '', done: true, due: null },
      { id: 'c', text: 'Call', done: true, due: 'Friday' },
      { id: 'd', text: 'Recap', done: false, due: null, choiceId: '6d1f2c1e-1111-4a2b-8c3d-000000000001', icon: 'Mail', iconColor: 'red' },
    ])).toEqual([
      { id: 'a', text: 'Send it', done: false, due: '2026-12-04', choiceId: null, icon: null, iconColor: null },
      { id: 'c', text: 'Call', done: true, due: null, choiceId: null, icon: null, iconColor: null },
      { id: 'd', text: 'Recap', done: false, due: null, choiceId: '6d1f2c1e-1111-4a2b-8c3d-000000000001', icon: 'Mail', iconColor: null },
    ])
    expect(followUpProgress([{ done: true }, { done: false }])).toEqual({ done: 1, total: 2 })
  })

  it('groups follow-ups into overdue, upcoming and done', () => {
    const g = groupFollowUps([
      { id: 'late', done: false, due: '2026-12-01' }, { id: 'none', done: false, due: null },
      { id: 'soon', done: false, due: '2026-12-10' }, { id: 'today', done: false, due: '2026-12-09' }, { id: 'ok', done: true, due: '2026-11-01' },
    ], '2026-12-09')
    expect([g.overdue, g.upcoming, g.done].map((l) => l.map((f) => f.id))).toEqual([['late'], ['today', 'soon', 'none'], ['ok']])
  })

  it('reads a stored pick back and writes the review in one line', () => {
    expect(cleanReviewPick({ key: 'strong_fit', icon: 'Bad icon!', iconColor: '#059669', category: 'fit' }))
      .toEqual({ choiceId: null, key: 'strong_fit', label: null, icon: null, iconColor: '#059669', category: 'fit' })
    expect(cleanReviewPick({ icon: 'Wrench' })).toBeNull()
    const t = (k: string) => k.split('.').pop()!
    const pick = (key: string) => ({ choiceId: null, key, label: null, icon: null, iconColor: null, category: null })
    expect(demoReviewLine({ disposition: 'completed', assessment: pick('strong_fit'), sentiment: { ...pick('x'), label: 'Warm' } }, t)).toBe('completed · strong_fit · Warm')
    expect(demoReviewLine({ disposition: 'no_show', assessment: pick('strong_fit'), sentiment: null }, t)).toBe('no_show')
    expect(demoReviewLine({ disposition: null, assessment: null, sentiment: null }, t)).toBe('')
  })
})

describe('quarterBounds with the fiscal calendar', () => {
  const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime()
  it('uses calendar quarters when no fiscal year is set', () => {
    expect(quarterBounds(new Date(2026, 11, 1))).toEqual({ start: day(2026, 10, 1), end: day(2027, 1, 1) })
    expect(quarterBounds(new Date(2026, 11, 1), { mode: 'calendar', startMonth: 2 })).toEqual({ start: day(2026, 10, 1), end: day(2027, 1, 1) })
  })
  it('follows a fiscal year that starts in another month', () => {
    // Fiscal year from February: quarters are Feb-Apr, May-Jul, Aug-Oct, Nov-Jan.
    const feb = { mode: 'fiscal' as const, startMonth: 2 }
    expect(quarterBounds(new Date(2026, 11, 1), feb)).toEqual({ start: day(2026, 11, 1), end: day(2027, 2, 1) })
    expect(quarterBounds(new Date(2027, 0, 15), feb)).toEqual({ start: day(2026, 11, 1), end: day(2027, 2, 1) })
    expect(quarterBounds(new Date(2026, 1, 1), feb)).toEqual({ start: day(2026, 2, 1), end: day(2026, 5, 1) })
  })
  it('counts only demos inside the fiscal quarter', () => {
    const demo = (iso: string) => ({ status: 'completed' as const, scheduledStart: iso, meetingMinutes: 60, reviewedAt: null, effortHours: null })
    const now = new Date(2026, 11, 1, 12)
    const list = [demo(new Date(2026, 9, 20, 10).toISOString()), demo(new Date(2026, 10, 20, 10).toISOString())]
    expect(demoMetrics(list, now).quarterDemos).toBe(2)
    expect(demoMetrics(list, now, { mode: 'fiscal', startMonth: 2 }).quarterDemos).toBe(1)
  })
})

describe('demoCardStage', () => {
  const now = new Date(2026, 11, 2, 10, 0)
  const at = (days: number, hour = 14) => new Date(2026, 11, 2 + days, hour, 0).toISOString()
  it('follows the board: reviewed, needs review, ready today, planning later', () => {
    expect(demoCardStage({ reviewed: true, needsReview: false, start: at(-3) }, now)).toBe('reviewed')
    expect(demoCardStage({ reviewed: false, needsReview: true, start: at(-1) }, now)).toBe('needs_review')
    expect(demoCardStage({ reviewed: false, needsReview: false, start: at(0) }, now)).toBe('ready')
    expect(demoCardStage({ reviewed: false, needsReview: false, start: at(0, 9) }, now)).toBe('ready')
    expect(demoCardStage({ reviewed: false, needsReview: false, start: at(1) }, now)).toBe('planning')
    expect(demoCardStage({ reviewed: false, needsReview: false, start: 'nope' }, now)).toBe('planning')
  })
})

describe('demoStartState', () => {
  const now = new Date('2026-12-06T12:00:00Z')
  const base = { status: 'planned' as const, scheduledStart: '2026-12-08T15:00:00Z', meetingMinutes: 60, runStartedAt: null, runEndedAt: null }
  it('offers Start on a planned demo still to come', () => {
    expect(demoStartState(base, now)).toBe('start')
  })
  it('grays Start out once the meeting ended with no run', () => {
    expect(demoStartState({ ...base, scheduledStart: '2026-12-02T15:00:00Z' }, now)).toBe('over')
  })
  it('offers Resume while the run is going, even past the meeting', () => {
    expect(demoStartState({ ...base, status: 'in_progress', scheduledStart: '2026-12-02T15:00:00Z', runStartedAt: '2026-12-02T15:00:00Z' }, now)).toBe('resume')
  })
  it('shows Presented once the run was ended', () => {
    expect(demoStartState({ ...base, status: 'in_progress', runStartedAt: '2026-12-02T15:00:00Z', runEndedAt: '2026-12-02T15:40:00Z' }, now)).toBe('presented')
  })
  it('shows Completed on a reviewed demo and nothing on an abandoned one', () => {
    expect(demoStartState({ ...base, status: 'completed' }, now)).toBe('completed')
    expect(demoStartState({ ...base, status: 'abandoned' }, now)).toBe('none')
  })
  it('works out the meeting end, an hour by default', () => {
    expect(demoMeetingEnd({ scheduledStart: '2026-12-02T15:00:00Z', meetingMinutes: 120 })?.toISOString()).toBe('2026-12-02T17:00:00.000Z')
    expect(demoMeetingEnd({ scheduledStart: '2026-12-02T15:00:00Z', meetingMinutes: null })?.toISOString()).toBe('2026-12-02T16:00:00.000Z')
    expect(demoMeetingEnd({ scheduledStart: null, meetingMinutes: 60 })).toBeNull()
  })
})

describe('demoCardStatus', () => {
  const now = new Date('2026-12-06T12:00:00Z')
  const base = { status: 'planned' as const, scheduledStart: '2026-12-08T15:00:00Z', meetingMinutes: 60, runStartedAt: null, runEndedAt: null }
  it('names each of the six states', () => {
    expect(demoCardStatus(base, now)).toBe('planned')
    expect(demoCardStatus({ ...base, scheduledStart: '2026-12-06T12:30:00Z' }, now)).toBe('soon')
    expect(demoCardStatus({ ...base, status: 'in_progress', runStartedAt: '2026-12-06T11:50:00Z' }, now)).toBe('running')
    expect(demoCardStatus({ ...base, scheduledStart: '2026-12-02T15:00:00Z' }, now)).toBe('review')
    expect(demoCardStatus({ ...base, status: 'completed' }, now)).toBe('reviewed')
    expect(demoCardStatus({ ...base, status: 'abandoned' }, now)).toBe('abandoned')
  })
  it('grays out only reviewed and abandoned demos', () => {
    expect(['planned', 'soon', 'running', 'review', 'reviewed', 'abandoned'].filter((s) => demoCardIsDone(s as never))).toEqual(['reviewed', 'abandoned'])
  })
  it('lists demos being presented, the run started last first, however old the meeting', () => {
    const run = (id: string, start: string, extra: Partial<DemoSummary> = {}) =>
      ({ ...demo(id, at(1, 9, 3)), status: 'in_progress' as const, runStartedAt: start, runEndedAt: null, ...extra })
    const demos = [
      run('april-run', at(2, 9)), // scheduled in April, older than last quarter, still being presented
      run('today-run', at(2, 10)),
      run('ended', at(2, 8), { runEndedAt: at(2, 9) }),
      run('dropped-run', at(2, 7), { status: 'abandoned' }),
      { ...demo('planned', at(3, 9)), runStartedAt: null, runEndedAt: null },
    ]
    expect(runningDemos(demos).map((d) => d.id)).toEqual(['today-run', 'april-run'])
  })
})

describe('demoLiveState', () => {
  const now = new Date('2026-12-07T16:00:00Z')
  it('counts live time without pauses, paused time from the pause, and nothing when not running', () => {
    const run = { runStartedAt: '2026-12-07T15:30:00Z', runEndedAt: null, runPausedAt: null, runPausedSeconds: 300 }
    expect(demoLiveState(run, now)).toEqual({ state: 'live', seconds: 1500 })
    expect(demoLiveState({ ...run, runPausedAt: '2026-12-07T15:58:00Z' }, now)).toEqual({ state: 'paused', seconds: 120 })
    expect(demoLiveState({ ...run, runEndedAt: '2026-12-07T15:50:00Z' }, now)).toBeNull()
    expect(demoLiveState({ ...run, runStartedAt: null }, now)).toBeNull()
  })
})
