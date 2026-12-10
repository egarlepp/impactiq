import { describe, it, expect } from 'vitest'
import { DEMO_BRIEF_LINES_MAX, DEMO_BRIEF_LINE_MAX, DEMO_BRIEF_SUMMARY_MAX, briefPlanStepIds, cleanDemoBrief, demoBriefLanguage, demoBriefOpen, parseDemoBrief, samePlanSteps } from './demoBrief.js'

describe('the prep brief', () => {
  it('reads the AI answer and bounds every part', () => {
    const long = 'x'.repeat(DEMO_BRIEF_LINE_MAX + 50)
    const brief = parseDemoBrief(`Here it is: ${JSON.stringify({
      summary: `  ${'s'.repeat(DEMO_BRIEF_SUMMARY_MAX + 20)}  `,
      focus: ['  Lead with   intake. ', '', 7, long],
      watch: 'not a list',
      questions: Array.from({ length: DEMO_BRIEF_LINES_MAX + 3 }, (_, i) => `Question ${i + 1}?`),
      extra: 'ignored',
    })}`)
    expect(brief?.summary).toHaveLength(DEMO_BRIEF_SUMMARY_MAX)
    expect(brief?.focus).toEqual(['Lead with intake.', long.slice(0, DEMO_BRIEF_LINE_MAX)])
    expect(brief?.watch).toEqual([])
    expect(brief?.questions).toHaveLength(DEMO_BRIEF_LINES_MAX)
    expect(Object.keys(brief!)).toEqual(['summary', 'focus', 'watch', 'questions'])
  })

  it('is nothing without a summary or without JSON', () => {
    expect(parseDemoBrief('no json here')).toBeNull()
    expect(parseDemoBrief('{ broken')).toBeNull()
    expect(parseDemoBrief(JSON.stringify({ summary: '   ', focus: ['a'] }))).toBeNull()
    expect(cleanDemoBrief(null)).toBeNull()
    expect(cleanDemoBrief([])).toBeNull()
  })

  it('maps a browser locale to an app language', () => {
    expect(demoBriefLanguage('pt-BR')).toBe('pt')
    expect(demoBriefLanguage('ja')).toBe('ja')
    expect(demoBriefLanguage('nl-NL')).toBe('en')
    expect(demoBriefLanguage(undefined)).toBe('en')
    expect(demoBriefLanguage('constructor')).toBe('en')
  })

  it('can be written until the demo is over', () => {
    expect(demoBriefOpen({ status: 'planned', runEndedAt: null })).toBe(true)
    expect(demoBriefOpen({ status: 'in_progress', runEndedAt: null })).toBe(true)
    expect(demoBriefOpen({ status: 'in_progress', runEndedAt: new Date() })).toBe(false)
    expect(demoBriefOpen({ status: 'completed', runEndedAt: null })).toBe(false)
    expect(demoBriefOpen({ status: 'abandoned', runEndedAt: null })).toBe(false)
  })
})

describe('the plan a brief was written from (v1.585.0)', () => {
  it('reads the step ids kept with a brief, and none from a brief that kept none', () => {
    expect(briefPlanStepIds({ summary: 'x', planStepIds: ['a', 'b'] })).toEqual(['a', 'b'])
    expect(briefPlanStepIds({ summary: 'x' })).toBeNull()
    expect(briefPlanStepIds({ planStepIds: ['a', 3] })).toBeNull()
    expect(briefPlanStepIds(null)).toBeNull()
  })

  it('counts a plan as the same only with the same steps in the same order', () => {
    expect(samePlanSteps(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(samePlanSteps(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(samePlanSteps(['a'], ['a', 'b'])).toBe(false)
    expect(samePlanSteps([], [])).toBe(true)
  })
})
