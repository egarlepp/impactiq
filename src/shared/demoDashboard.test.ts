import { describe, it, expect } from 'vitest'
import { demoPresentedMinutes, demoWasHeld, demoWeekStart, summarizeDemoDashboard, type DemoDashboardRow } from './demoDashboard.js'

const NOW = new Date('2026-11-20T12:00:00Z')
let n = 0
const row = (extra: Partial<DemoDashboardRow> = {}): DemoDashboardRow => ({
  id: `d${++n}`, ownerId: 'u1', ownerName: 'Ann', status: 'planned', scheduledStart: '2026-11-10T15:00:00Z', meetingMinutes: 60,
  runStartedAt: null, runEndedAt: null, runPausedSeconds: 0, outcome: null, reviewedAt: null, subtypeName: null, fromTemplate: false,
  products: [{ id: 'p1', name: 'Acme Vault' }], leaderScore: null, ledByCaller: true, ...extra,
})
const ran = (extra: Partial<DemoDashboardRow> = {}): DemoDashboardRow =>
  row({ runStartedAt: '2026-11-10T15:00:00Z', runEndedAt: '2026-11-10T15:50:00Z', runPausedSeconds: 300, ...extra })

describe('the Demos dashboard roll-up', () => {
  it('says a demo was held when its run ended or it has an outcome, but not a no-show, a reschedule or an abandoned one', () => {
    expect(demoWasHeld(ran())).toBe(true)
    expect(demoWasHeld(row({ outcome: 'mixed', status: 'completed' }))).toBe(true)
    expect(demoWasHeld(row({ outcome: 'no_show', status: 'completed' }))).toBe(false)
    expect(demoWasHeld(ran({ outcome: 'rescheduled', status: 'completed' }))).toBe(false)
    expect(demoWasHeld(ran({ status: 'abandoned' }))).toBe(false)
    expect(demoWasHeld(row())).toBe(false)
  })

  it('measures presented minutes without the pauses, only for a finished run', () => {
    expect(demoPresentedMinutes(ran())).toBe(45)
    expect(demoPresentedMinutes({ ...ran(), runPresentedSeconds: 1800 })).toBe(30)
    expect(demoPresentedMinutes(row({ runStartedAt: '2026-11-10T15:00:00Z' }))).toBeNull()
  })

  it('puts a time in the week of its Monday', () => {
    expect(demoWeekStart('2026-11-10T15:00:00Z')).toBe('2026-11-09')
    expect(demoWeekStart('2026-11-15T23:00:00Z')).toBe('2026-11-09')
    expect(demoWeekStart('2026-11-16T00:00:00Z')).toBe('2026-11-16')
  })

  it('adds up totals, outcomes, products, Subtypes, weeks and people', () => {
    const d = summarizeDemoDashboard([
      ran({ outcome: 'landed_well', status: 'completed', reviewedAt: '2026-11-10T17:00:00Z', subtypeName: 'Overview', fromTemplate: true, leaderScore: 4 }),
      ran({ ownerId: 'u2', ownerName: 'Bob', meetingMinutes: 30, products: [{ id: 'p1', name: 'Acme Vault' }, { id: 'p2', name: 'Acme Relay' }], leaderScore: 5 }),
      row({ ownerId: 'u2', ownerName: 'Bob', outcome: 'no_show', status: 'completed', scheduledStart: '2026-11-17T15:00:00Z' }),
      row({ scheduledStart: '2026-11-25T15:00:00Z' }),
      row({ scheduledStart: null }),
    ], NOW)
    expect(d.totals).toEqual({
      demos: 4, held: 2, upcoming: 1, needsReview: 1, reviewed: 2, fromTemplate: 1, presentedMinutes: 90, avgPresentedMinutes: 45, avgPlannedMinutes: 45,
    })
    expect(Object.fromEntries(d.outcomes.map((o) => [o.key, o.count]))).toEqual({ landed_well: 1, mixed: 0, did_not_land: 0, no_show: 1, rescheduled: 0, none: 2 })
    expect(d.products).toEqual([
      { id: 'p1', name: 'Acme Vault', demos: 4, held: 2, landedWell: 1 },
      { id: 'p2', name: 'Acme Relay', demos: 1, held: 1, landedWell: 0 },
    ])
    expect(d.subtypes).toEqual([{ name: 'Overview', demos: 1, held: 1 }, { name: null, demos: 3, held: 1 }])
    expect(d.weeks).toEqual([
      { weekStart: '2026-11-09', demos: 2, held: 2 },
      { weekStart: '2026-11-16', demos: 1, held: 0 },
      { weekStart: '2026-11-23', demos: 1, held: 0 },
    ])
    expect(d.people).toEqual([
      { userId: 'u1', name: 'Ann', demos: 2, held: 1, reviewed: 1, needsReview: 0, landedWell: 1, presentedMinutes: 45, scored: 1, avgLeaderScore: 4 },
      { userId: 'u2', name: 'Bob', demos: 2, held: 1, reviewed: 1, needsReview: 1, landedWell: 0, presentedMinutes: 45, scored: 1, avgLeaderScore: 5 },
    ])
  })

  it('lists nobody by person when the caller leads none of the teams in view', () => {
    const d = summarizeDemoDashboard([ran({ ledByCaller: false }), row({ ledByCaller: false })], NOW)
    expect(d.totals.demos).toBe(2)
    expect(d.people).toBeNull()
  })

  it('lists by person only the demos of teams the caller leads', () => {
    const d = summarizeDemoDashboard([ran(), ran({ ownerId: 'u9', ownerName: 'Zed', ledByCaller: false })], NOW)
    expect(d.people?.map((p) => p.userId)).toEqual(['u1'])
  })
})
