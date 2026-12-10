import { describe, expect, it } from 'vitest'
import type { QuestionAsk } from './demoQuestionLinks.js'
import { discoveryQuestionsForStep, readFoldViews, readRunTicks, toggleTick, writeRunTicks } from './demoRunFolds.js'

describe('readFoldViews', () => {
  it('defaults every panel to rows', () => {
    expect(readFoldViews(null)).toEqual({ discovery: 'rows', stories: 'rows' })
    expect(readFoldViews('not json')).toEqual({ discovery: 'rows', stories: 'rows' })
    expect(readFoldViews('[]')).toEqual({ discovery: 'rows', stories: 'rows' })
  })
  it('keeps known views only', () => {
    expect(readFoldViews(JSON.stringify({ discovery: 'one', stories: 'grid', other: 'one' }))).toEqual({ discovery: 'one', stories: 'rows' })
  })
})

describe('run ticks', () => {
  const run = '2026-12-08T15:00:00.000Z'
  it('reads back what was written for the same run', () => {
    expect(readRunTicks(writeRunTicks(run, ['q:a', 's:b', 'q:a']), run)).toEqual(['q:a', 's:b'])
  })
  it('starts empty for another run or no run', () => {
    const stored = writeRunTicks(run, ['q:a'])
    expect(readRunTicks(stored, '2026-12-09T15:00:00.000Z')).toEqual([])
    expect(readRunTicks(stored, null)).toEqual([])
    expect(readRunTicks('{bad', run)).toEqual([])
  })
  it('drops anything that is not a key', () => {
    expect(readRunTicks(JSON.stringify({ run, keys: ['q:a', 3, '', null] }), run)).toEqual(['q:a'])
  })
  it('toggles one key', () => {
    expect(toggleTick(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleTick(['a', 'b'], 'a')).toEqual(['b'])
  })
})

describe('discoveryQuestionsForStep', () => {
  const q = (id: string, productId: string | null, question: string, impactText = '', kind = 'choice', askDuring?: QuestionAsk[]) => ({ id, productId, kind, question, options: [{ impactText }], ...(askDuring ? { askDuring } : {}) })
  const questions = [
    q('a', 'p1', 'How do requests reach the team?'),
    q('b', null, 'Who owns the process?', 'Spend time in the workflow builder.'),
    q('c', 'p2', 'How do requests arrive?'),
    q('d', 'p1', 'Which requests matter?', '', 'open'),
  ]
  const step = { id: 's1', productId: 'p1', title: 'Requests in the workflow builder', useCaseId: 'u1' }
  it('matches on the question or an answer, same product or All products', () => {
    expect([...discoveryQuestionsForStep(step, questions)]).toEqual([['a', 'matched'], ['b', 'matched']])
  })
  it('matches nothing without a step', () => {
    expect(discoveryQuestionsForStep(null, questions).size).toBe(0)
  })
  it('marks a tied question on its step or its whole use case, open ones too', () => {
    const tied = [
      q('e', 'p1', 'What happens today?', '', 'choice', [{ useCaseId: 'u1', stepId: 's1' }]),
      q('f', 'p1', 'Who signs off?', '', 'open', [{ useCaseId: 'u1', stepId: null }]),
    ]
    expect([...discoveryQuestionsForStep(step, tied)]).toEqual([['e', 'linked'], ['f', 'linked']])
  })
  it('never guesses a tied question onto another step, whatever its wording', () => {
    const tied = [q('g', 'p1', 'How do requests reach the workflow builder?', '', 'choice', [{ useCaseId: 'u2', stepId: 's9' }])]
    expect(discoveryQuestionsForStep(step, tied).size).toBe(0)
  })
})
