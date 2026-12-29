import { describe, expect, it } from 'vitest'
import { isRunPath, meetingClock, readNotesPlace, readWalkthroughView, runTones } from './demoRunView.js'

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

describe('meetingClock', () => {
  const start = '2026-12-28T15:00:00.000Z'
  const at = (seconds: number) => Date.parse(start) + seconds * 1000
  it('counts down in days, then hours, then seconds in the last hour, amber in the last 5 minutes', () => {
    expect(meetingClock(start, at(-(9 * 86_400 + 5 * 3_600 + 60)))).toMatchObject({ started: false, unit: 'days', days: 9, hours: 5, soon: false })
    expect(meetingClock(start, at(-(4 * 3_600 + 21 * 60)))).toMatchObject({ unit: 'hours', hours: 4, minutes: 21 })
    expect(meetingClock(start, at(-754))).toMatchObject({ unit: 'minutes', minutes: 12, seconds: 34, soon: false })
    expect(meetingClock(start, at(-300))).toMatchObject({ minutes: 5, seconds: 0, soon: true })
  })
  it('counts up once the meeting has started, and says nothing without a time', () => {
    expect(meetingClock(start, at(0))).toMatchObject({ started: true, unit: 'minutes', minutes: 0, soon: false })
    expect(meetingClock(start, at(26 * 3_600))).toMatchObject({ started: true, unit: 'days', days: 1, hours: 2 })
    expect(meetingClock(null, at(0))).toBeNull()
  })
})

describe('isRunPath', () => {
  it('matches the presenter view only', () => {
    expect(isRunPath('/demos/abc/run')).toBe(true)
    expect(isRunPath('/demos/abc')).toBe(false)
    expect(isRunPath('/demos/abc/run/x')).toBe(false)
  })
})
