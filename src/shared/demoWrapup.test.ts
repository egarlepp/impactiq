import { describe, it, expect } from 'vitest'
import { ACTIVITY_NOTES_MAX, DEMO_WRAPUP_TEXT_MAX, applyWrapupToNotes, buildWrapupText, demoCanWrapUp, parseWrapupFill, wrapupEffortHours } from './demoWrapup.js'

describe('buildWrapupText', () => {
  it('writes the heading, the filled lines and the lists that have items', () => {
    const text = buildWrapupText({
      heading: 'Demo wrap-up:  Acme Vault',
      lines: [{ label: 'Outcome', value: 'Landed well' }, { label: 'Next step', value: '  ' }, { label: 'Summary', value: 'Two lines\nof summary' }],
      lists: [{ label: 'Follow-ups', items: ['Send the deck', ' '] }, { label: 'Competitors', items: [] }],
    })
    expect(text).toBe('Demo wrap-up: Acme Vault\nOutcome: Landed well\nSummary: Two lines\nof summary\nFollow-ups:\n- Send the deck')
  })

  it('cuts a text that is too long', () => {
    const text = buildWrapupText({ heading: 'H', lines: [{ label: 'Summary', value: 'x'.repeat(DEMO_WRAPUP_TEXT_MAX * 2) }], lists: [] })
    expect(text.length).toBe(DEMO_WRAPUP_TEXT_MAX)
    expect(text.endsWith('…')).toBe(true)
  })
})

describe('applyWrapupToNotes', () => {
  it('starts the notes, or goes after what is there', () => {
    expect(applyWrapupToNotes('', '', 'Wrap')).toBe('Wrap')
    expect(applyWrapupToNotes('Mine\n', '', 'Wrap')).toBe('Mine\n\nWrap')
  })

  it('replaces the text added last time where it still stands', () => {
    expect(applyWrapupToNotes('Mine\n\nOld wrap\n\nAfter', 'Old wrap', 'New wrap')).toBe('Mine\n\nNew wrap\n\nAfter')
  })

  it('goes to the end when the earlier text was edited away', () => {
    expect(applyWrapupToNotes('Mine, edited', 'Old wrap', 'New wrap')).toBe('Mine, edited\n\nNew wrap')
  })

  it('answers null when the notes would be too long', () => {
    expect(applyWrapupToNotes('n'.repeat(ACTIVITY_NOTES_MAX - 3), '', 'Wrap')).toBeNull()
  })
})

describe('wrapupEffortHours', () => {
  it('rounds to the quarter hour, at least one quarter and at most a day', () => {
    expect(wrapupEffortHours(0)).toBe(0.25)
    expect(wrapupEffortHours(40 * 60)).toBe(0.75)
    expect(wrapupEffortHours(52 * 60)).toBe(0.75)
    expect(wrapupEffortHours(53 * 60)).toBe(1)
    expect(wrapupEffortHours(90 * 3600)).toBe(24)
  })
})

describe('demoCanWrapUp', () => {
  it('needs an ended run or an outcome', () => {
    expect(demoCanWrapUp({ runEndedAt: null, outcome: null })).toBe(false)
    expect(demoCanWrapUp({ runEndedAt: '2026-12-01T10:00:00Z', outcome: null })).toBe(true)
    expect(demoCanWrapUp({ runEndedAt: null, outcome: 'mixed' })).toBe(true)
  })
})

describe('buildWrapupText blocks', () => {
  it('puts free lines between the labelled lines and the lists', () => {
    const text = buildWrapupText({ heading: 'H', lines: [{ label: 'Outcome', value: 'Mixed' }], blocks: ['Presented: 41:00\n\n  Steps shown: A, B', ' '], lists: [{ label: 'Follow-ups', items: ['One'] }] })
    expect(text).toBe('H\nOutcome: Mixed\nPresented: 41:00\nSteps shown: A, B\nFollow-ups:\n- One')
  })
})

describe('parseWrapupFill', () => {
  it('keeps only the parts asked for, bounded and cleaned', () => {
    const answer = 'Here you go: {"outcome":"landed_well","summary":"  Went\\n well ","nextStep":"Workshop","followUps":["Send deck","",7],"competitors":["Initrode"]}'
    expect(parseWrapupFill(answer, ['outcome', 'summary', 'followUps'])).toEqual({ outcome: 'landed_well', summary: 'Went well', followUps: ['Send deck'] })
  })

  it('answers no outcome for a value that is not one, and null for no JSON', () => {
    expect(parseWrapupFill('{"outcome":"great"}', ['outcome', 'competitors'])).toEqual({ outcome: null, competitors: [] })
    expect(parseWrapupFill('I could not read that.', ['summary'])).toBeNull()
    expect(parseWrapupFill('[1,2]', ['summary'])).toBeNull()
  })
})
