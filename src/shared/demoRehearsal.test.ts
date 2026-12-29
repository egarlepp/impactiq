import { describe, expect, it } from 'vitest'
import { canRehearse, newRehearsal, toggleRehearsalPause } from './demoRehearsal.js'
import { runElapsedSeconds } from './demoRun.js'

const start = '2026-12-28T15:00:00.000Z'
const before = (min: number) => Date.parse(start) - min * 60_000

describe('canRehearse', () => {
  it('offers a rehearsal until 30 minutes before the meeting', () => {
    expect(canRehearse(start, before(31))).toBe(true)
    expect(canRehearse(start, before(30))).toBe(false)
    expect(canRehearse(start, before(0))).toBe(false)
    expect(canRehearse(start, before(-600))).toBe(false)
  })
  it('always offers one for a demo with no meeting time', () => {
    expect(canRehearse(null, before(0))).toBe(true)
  })
})

describe('a rehearsal run', () => {
  it('counts its clock without the paused time', () => {
    const at = (s: number) => new Date(before(60) + s * 1000)
    let run = newRehearsal(null, at(0))
    expect(run.meetingMinutes).toBe(60)
    run = toggleRehearsalPause(run, at(60))
    expect(run.pauseCount).toBe(1)
    run = toggleRehearsalPause(run, at(90))
    expect(run.pausedAt).toBeNull()
    expect(runElapsedSeconds(run, at(100))).toBe(70)
  })
})
