import { describe, expect, it } from 'vitest'
import { isRunPath, meetingCountdown, readNotesPlace, readWalkthroughView, runTones } from './demoRunView.js'

describe('runTones', () => {
  it('gives each use case the next color and keeps it when the use case comes back', () => {
    const g = (id: string | null) => ({ useCase: id ? { id } : null })
    expect([...runTones([g('a'), g(null), g('b'), g('a'), g('c'), g('d'), g('e')])]).toEqual([['a', 1], ['b', 2], ['c', 3], ['d', 4], ['e', 1]])
  })
})

describe('what the browser kept', () => {
  it('falls back to the defaults on anything unknown', () => {
    expect(readWalkthroughView(null)).toBe('current')
    expect(readWalkthroughView('all')).toBe('all')
    expect(readNotesPlace('elsewhere')).toBe('page')
    expect(readNotesPlace('floating')).toBe('floating')
  })
})

describe('meetingCountdown', () => {
  const start = '2026-12-28T15:00:00.000Z'
  const at = (min: number) => Date.parse(start) + min * 60_000
  it('counts down close to the meeting, up during it, and gives the date otherwise', () => {
    expect(meetingCountdown(start, 45, at(-4))).toEqual({ kind: 'in', minutes: 4 })
    expect(meetingCountdown(start, 45, at(0))).toEqual({ kind: 'now' })
    expect(meetingCountdown(start, 45, at(10))).toEqual({ kind: 'ago', minutes: 10 })
    expect(meetingCountdown(start, 45, at(46))).toEqual({ kind: 'date' })
    expect(meetingCountdown(start, 45, at(-500))).toEqual({ kind: 'date' })
    expect(meetingCountdown(null, 45, at(0))).toBeNull()
  })
})

describe('isRunPath', () => {
  it('matches the presenter view only', () => {
    expect(isRunPath('/demos/abc/run')).toBe(true)
    expect(isRunPath('/demos/abc')).toBe(false)
    expect(isRunPath('/demos/abc/run/x')).toBe(false)
  })
})
