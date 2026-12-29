import { describe, it, expect } from 'vitest'
import { isRunPopOut, isRunRehearsal, readRunWindowMessage, runChannelName, runPopOutUrl, runWindowAlive, runWindowName, RUN_WINDOW_SILENCE_MS } from './demoRunWindow.js'

describe('demoRunWindow', () => {
  it('marks the own window in the URL', () => {
    expect(runPopOutUrl('abc')).toBe('/demos/abc/run?window=popout')
    const rehearsal = new URL(runPopOutUrl('abc', true), 'https://x.test').searchParams
    expect(isRunPopOut(rehearsal) && isRunRehearsal(rehearsal)).toBe(true)
    expect(isRunRehearsal(new URLSearchParams('window=popout'))).toBe(false)
    expect(isRunPopOut(new URLSearchParams('window=popout'))).toBe(true)
    expect(isRunPopOut(new URLSearchParams('window=other'))).toBe(false)
    expect(isRunPopOut(new URLSearchParams(''))).toBe(false)
  })

  it('names one window and one channel per demo', () => {
    expect(runWindowName('a')).not.toBe(runWindowName('b'))
    expect(runChannelName('a')).not.toBe(runChannelName('b'))
  })

  it('reads only the messages it knows', () => {
    expect(readRunWindowMessage({ type: 'here' })).toBe('here')
    expect(readRunWindowMessage({ type: 'ended' })).toBe('ended')
    expect(readRunWindowMessage({ type: 'nope' })).toBeNull()
    expect(readRunWindowMessage({ type: 5 })).toBeNull()
    expect(readRunWindowMessage('here')).toBeNull()
    expect(readRunWindowMessage(null)).toBeNull()
  })

  it('treats a window that went quiet as gone', () => {
    expect(runWindowAlive(null, 1000)).toBe(false)
    expect(runWindowAlive(1000, 1000 + RUN_WINDOW_SILENCE_MS - 1)).toBe(true)
    expect(runWindowAlive(1000, 1000 + RUN_WINDOW_SILENCE_MS)).toBe(false)
  })
})
