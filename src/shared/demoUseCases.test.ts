import { describe, it, expect } from 'vitest'
import { emptyUseCaseSections, groupStepsByUseCase, hasNamedGroup, pickForUseCase, scriptHasContent, stepsInUseCaseOrder, useCaseOffered, useCaseTime } from './demoUseCases.js'

const step = (id: string, useCaseId: string | null, durationMinutes = 5, optional = false) => ({ id, useCaseId, durationMinutes, optional })

describe('useCaseTime', () => {
  it('adds up only the use case\'s own steps, with optional steps counted apart', () => {
    const steps = [step('a', 'u1', 3), step('b', 'u1', 7, true), step('c', 'u2', 10), step('d', null, 4)]
    expect(useCaseTime('u1', steps)).toEqual({ steps: 2, totalMinutes: 10, requiredMinutes: 3 })
    expect(useCaseTime('u3', steps)).toEqual({ steps: 0, totalMinutes: 0, requiredMinutes: 0 })
  })
})

describe('stepsInUseCaseOrder', () => {
  it('runs use case by use case, keeps each group\'s order and puts loose steps last', () => {
    const steps = [step('a', 'u2'), step('b', null), step('c', 'u1'), step('d', 'u2'), step('e', 'u1')]
    expect(stepsInUseCaseOrder(steps, ['u1', 'u2']).map((s) => s.id)).toEqual(['c', 'e', 'a', 'd', 'b'])
  })

  it('treats a step whose use case is not in the list as loose, and never drops a step', () => {
    const steps = [step('a', 'gone'), step('b', 'u1'), step('c', null)]
    expect(stepsInUseCaseOrder(steps, ['u1']).map((s) => s.id)).toEqual(['b', 'a', 'c'])
    expect(stepsInUseCaseOrder(steps, []).map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('emptyUseCaseSections', () => {
  it('names the sections with nothing in them, in the order a use case is told', () => {
    expect(emptyUseCaseSections({ goal: '  ', valueIds: [], storyIds: [], questionIds: [] }, 0)).toEqual(['goal', 'value', 'show', 'story', 'engage'])
    expect(emptyUseCaseSections({ goal: 'A goal', valueIds: ['v'], storyIds: [], questionIds: ['q'] }, 2)).toEqual(['story'])
    expect(emptyUseCaseSections({ goal: 'A goal', valueIds: ['v'], storyIds: ['s'], questionIds: ['q'] }, 1)).toEqual([])
  })
})

describe('groupStepsByUseCase', () => {
  const useCases = [{ id: 'u1', title: 'First' }, { id: 'u2', title: 'Second' }]

  it('keeps the order and groups each run of neighbouring steps that share a use case', () => {
    const steps = [step('a', 'u1'), step('b', 'u1'), step('c', 'u2'), step('d', null), step('e', 'u1')]
    const groups = groupStepsByUseCase(steps, useCases)
    expect(groups.map((g) => [g.useCase?.id ?? null, g.start, g.steps.map((s) => s.id)])).toEqual([
      ['u1', 0, ['a', 'b']], ['u2', 2, ['c']], [null, 3, ['d']], ['u1', 4, ['e']],
    ])
    expect(groups.flatMap((g) => g.steps)).toEqual(steps)
    expect(hasNamedGroup(groups)).toBe(true)
  })

  it('lists a step under no use case when its use case was not sent, and joins it with loose neighbours', () => {
    const loose: { id: string; useCaseId?: string | null }[] = [step('a', 'hidden'), step('b', null), { id: 'c' }]
    const groups = groupStepsByUseCase(loose, useCases)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.useCase).toBeNull()
    expect(hasNamedGroup(groups)).toBe(false)
    expect(groupStepsByUseCase([], useCases)).toEqual([])
  })
})

describe('pickForUseCase', () => {
  const items = [
    { id: 'a', allProducts: true, productIds: [] },
    { id: 'b', allProducts: false, productIds: ['p1'] },
    { id: 'c', allProducts: false, productIds: ['p2'] },
    { id: 'd', allProducts: false, productIds: [] },
  ]

  it('keeps the use case\'s own order and drops what is gone or not offered for its product', () => {
    expect(pickForUseCase(['c', 'b', 'gone', 'a', 'd'], items, 'p1').map((i) => i.id)).toEqual(['b', 'a'])
    expect(pickForUseCase([], items, 'p1')).toEqual([])
  })

  it('keeps only what is for every product when the use case is kept for All products', () => {
    expect(pickForUseCase(['c', 'b', 'a', 'd'], items, null).map((i) => i.id)).toEqual(['a'])
  })
})

describe('useCaseOffered', () => {
  it('offers a product\'s use case in a demo of that product, and one kept for All products in any demo', () => {
    expect(useCaseOffered({ productId: 'p1' }, ['p1', 'p2'])).toBe(true)
    expect(useCaseOffered({ productId: 'p3' }, ['p1', 'p2'])).toBe(false)
    expect(useCaseOffered({ productId: null }, ['p2'])).toBe(true)
  })
})

describe('scriptHasContent', () => {
  it('is false only when nothing was picked', () => {
    expect(scriptHasContent({ values: [], stories: [], questions: [] })).toBe(false)
    expect(scriptHasContent({ values: [], stories: [], questions: [{ id: 'q', question: 'Why now?' }] })).toBe(true)
  })
})
