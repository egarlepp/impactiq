import { describe, expect, it } from 'vitest'
import {
  askLabels, askTargetsInScope, askedAtStep, asksInTargets, cleanQuestionAsks, toggleStepAsk, toggleUseCaseAsk, type AskTargetProduct,
} from './demoQuestionLinks.js'
import { discoveryStepFlags } from './demoPlanPage.js'
import { scriptHasContent, scriptQuestionsAtStep } from './demoUseCases.js'

const targets: AskTargetProduct[] = [
  { productId: 'p1', productName: 'Acme Vault', useCases: [
    { id: 'u1', title: 'Prove who changed what', steps: [{ id: 's1', title: 'Audit trail' }, { id: 's2', title: 'Permissions' }] },
    { id: 'u2', title: 'Change a workflow', steps: [{ id: 's3', title: 'Builder' }] },
  ] },
  { productId: 'p2', productName: 'Acme Shield', useCases: [{ id: 'u3', title: 'Block a threat', steps: [{ id: 's4', title: 'Alert' }] }] },
]

describe('Ask During', () => {
  it('keeps each place once and drops a step its whole use case covers', () => {
    expect(cleanQuestionAsks([
      { useCaseId: 'u1', stepId: 's1' }, { useCaseId: 'u1', stepId: null }, { useCaseId: 'u1', stepId: null }, { useCaseId: 'u2', stepId: 's3' }, { useCaseId: 'u2', stepId: 's3' },
    ])).toEqual([{ useCaseId: 'u1', stepId: null }, { useCaseId: 'u2', stepId: 's3' }])
  })

  it('asks at the tied step, or at every step of a use case tied whole', () => {
    expect(askedAtStep([{ useCaseId: 'u1', stepId: 's1' }], { id: 's1', useCaseId: 'u1' })).toBe(true)
    expect(askedAtStep([{ useCaseId: 'u1', stepId: 's1' }], { id: 's2', useCaseId: 'u1' })).toBe(false)
    expect(askedAtStep([{ useCaseId: 'u1', stepId: null }], { id: 's2', useCaseId: 'u1' })).toBe(true)
    expect(askedAtStep([{ useCaseId: 'u1', stepId: null }], { id: 's9' })).toBe(false)
    expect(askedAtStep(undefined, { id: 's1', useCaseId: 'u1' })).toBe(false)
    expect(askedAtStep([{ useCaseId: 'u1', stepId: null }], null)).toBe(false)
  })

  it('offers the use cases of the question\'s own products', () => {
    expect(askTargetsInScope(targets, { allProducts: true, productIds: [] }).map((p) => p.productId)).toEqual(['p1', 'p2'])
    expect(askTargetsInScope(targets, { allProducts: false, productIds: ['p2'] }).map((p) => p.productId)).toEqual(['p2'])
    expect(askTargetsInScope(targets, { allProducts: false, productIds: [] })).toEqual([])
  })

  it('leaves out a tie the targets no longer hold, or one whose step moved to another use case', () => {
    expect(asksInTargets([
      { useCaseId: 'u1', stepId: 's1' }, { useCaseId: 'gone', stepId: null }, { useCaseId: 'u1', stepId: 's3' }, { useCaseId: 'u3', stepId: null },
    ], targets.slice(0, 1))).toEqual([{ useCaseId: 'u1', stepId: 's1' }])
  })

  it('names each tie in the targets\' order', () => {
    expect(askLabels([{ useCaseId: 'u3', stepId: null }, { useCaseId: 'u1', stepId: 's2' }], targets)).toEqual(['Prove who changed what › Permissions', 'Block a threat'])
    expect(askLabels([], targets)).toEqual([])
  })

  it('ticks a whole use case in place of its steps, and leaves steps alone while it is ticked', () => {
    const steps = toggleStepAsk(toggleStepAsk([], 'u1', 's1'), 'u1', 's2')
    expect(steps).toEqual([{ useCaseId: 'u1', stepId: 's1' }, { useCaseId: 'u1', stepId: 's2' }])
    const whole = toggleUseCaseAsk(steps, 'u1')
    expect(whole).toEqual([{ useCaseId: 'u1', stepId: null }])
    expect(toggleStepAsk(whole, 'u1', 's1')).toEqual(whole)
    expect(toggleUseCaseAsk(whole, 'u1')).toEqual([])
    expect(toggleStepAsk(steps, 'u1', 's1')).toEqual([{ useCaseId: 'u1', stepId: 's2' }])
  })
})

describe('discoveryStepFlags with tied questions', () => {
  const steps = [
    { id: 's1', productId: 'p1', title: 'Audit trail and permissions', useCaseId: 'u1' },
    { id: 's2', productId: 'p1', title: 'Set the scene', useCaseId: 'u1' },
    { id: 's3', productId: 'p1', title: 'Audit reports', useCaseId: 'u2' },
  ]
  const tied = { id: 'q1', productId: 'p1', options: [{ label: 'Yes', impactText: 'Keep the audit step in.' }], askDuring: [{ useCaseId: 'u1', stepId: 's2' }] }
  it('marks only the tied step: a question mark until answered, a star once it is', () => {
    expect([...discoveryStepFlags(steps, [tied], {})]).toEqual([['s2', 'decide']])
    expect([...discoveryStepFlags(steps, [tied], { q1: 'Yes' })]).toEqual([['s2', 'stress']])
  })
  it('marks every step of a use case tied whole', () => {
    const flags = discoveryStepFlags(steps, [{ ...tied, askDuring: [{ useCaseId: 'u1', stepId: null }] }], {})
    expect([...flags.keys()]).toEqual(['s1', 's2'])
  })
  it('still matches a question with no tie by its wording', () => {
    expect([...discoveryStepFlags(steps, [{ ...tied, askDuring: [] }], {}).keys()]).toEqual(['s1', 's3'])
  })
})

describe('a use case\'s questions at a step', () => {
  const script = { values: [], stories: [], questions: [{ id: 'a', question: 'Whole use case?' }], stepQuestions: [{ id: 'b', question: 'Only here?', stepId: 's1' }, { id: 'a', question: 'Whole use case?', stepId: 's1' }, { id: 'c', question: 'Elsewhere?', stepId: 's2' }] }
  it('lists the use case\'s own, then the ones tied to that step, each once', () => {
    expect(scriptQuestionsAtStep(script, 's1')).toEqual([{ id: 'a', question: 'Whole use case?', stepOnly: false }, { id: 'b', question: 'Only here?', stepOnly: true }])
    expect(scriptQuestionsAtStep(script, 's9')).toEqual([{ id: 'a', question: 'Whole use case?', stepOnly: false }])
  })
  it('counts step questions as content', () => {
    expect(scriptHasContent({ values: [], stories: [], questions: [], stepQuestions: [{ id: 'b', question: 'Only here?', stepId: 's1' }] })).toBe(true)
    expect(scriptHasContent({ values: [], stories: [], questions: [] })).toBe(false)
  })
})
