import { describe, expect, it } from 'vitest'
import { demoTranscriptAttached, demoTranscriptCardShown, demoTranscriptReminder, storableTranscript } from './demoTranscript.js'

const ended = { runEndedAt: '2026-12-01T10:00:00.000Z', disposition: null }

describe('the Call transcript card', () => {
  it('appears once the demo has ended, as a reminder while nothing is attached', () => {
    expect(demoTranscriptCardShown({ runEndedAt: null, disposition: null }, false)).toBe(false)
    expect(demoTranscriptCardShown(ended, false)).toBe(true)
    expect(demoTranscriptReminder(ended, false)).toBe(true)
    expect(demoTranscriptReminder(ended, true)).toBe(false)
    expect(demoTranscriptReminder({ runEndedAt: null, disposition: 'completed' }, false)).toBe(true)
  })

  it('stays away from a No-Show or Cancelled demo unless something is attached', () => {
    for (const disposition of ['no_show', 'cancelled']) {
      expect(demoTranscriptCardShown({ runEndedAt: null, disposition }, false)).toBe(false)
      expect(demoTranscriptReminder({ runEndedAt: null, disposition }, false)).toBe(false)
      expect(demoTranscriptCardShown({ runEndedAt: null, disposition }, true)).toBe(true)
    }
  })

  it('counts a kept text or a linked call as attached', () => {
    expect(demoTranscriptAttached({ stored: null, calls: [] })).toBe(false)
    expect(demoTranscriptAttached({ stored: { kind: 'paste', fileName: null, chars: 300, attachedAt: '' }, calls: [] })).toBe(true)
    expect(demoTranscriptAttached({ stored: null, calls: [{ id: 'c1', title: null, startedAt: null, durationS: null }] })).toBe(true)
  })
})

describe('storableTranscript', () => {
  it('cleans caption markup and checks the limits on what is kept', () => {
    const line = 'Hello, this is the restore flow we talked about last week, shown end to end.'
    const vtt = ['WEBVTT', '', '1', '00:00:01.000 --> 00:00:04.000', `<v Dana>${line}</v>`].join('\n')
    expect(storableTranscript(vtt.repeat(1))).toEqual({ error: 'too_short' })
    const long = Array.from({ length: 4 }, () => vtt).join('\n\n')
    const kept = storableTranscript(long)
    expect('text' in kept && kept.text.startsWith(`Dana: ${line}`)).toBe(true)
    expect('text' in kept && !kept.text.includes('-->')).toBe(true)
    expect(storableTranscript('x'.repeat(200_001))).toEqual({ error: 'too_long' })
  })
})
