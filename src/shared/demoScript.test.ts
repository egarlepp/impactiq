import { describe, expect, it } from 'vitest'
import {
  DEMO_SCRIPT_MAX, cleanDemoScript, isRecommendedUseCase, scriptForProducts, scriptItemTime, scriptedUseCaseIds, scriptMoved, scriptWith, scriptWithStep, scriptWithout,
  type DemoScriptItem,
} from './demoScript.js'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const item = (n: number, skips: number[] = []): DemoScriptItem => ({ useCaseId: id(n), skipStepIds: skips.map(id) })
const order = (script: readonly DemoScriptItem[]) => script.map((i) => Number(i.useCaseId.slice(-4)))

describe('cleanDemoScript', () => {
  it('keeps well-formed items, each use case once, ids in lower case', () => {
    const upper = id(1).replace('8000', '8000').toUpperCase()
    expect(cleanDemoScript([{ useCaseId: upper, skipStepIds: [id(7), id(7), 'nope', 4] }, item(1), 'x', null, { useCaseId: 'bad' }, item(2)]))
      .toEqual([{ useCaseId: id(1), skipStepIds: [id(7)] }, item(2)])
  })

  it('reads anything that is not a list as no script, and stops at the limit', () => {
    expect(cleanDemoScript(null)).toEqual([])
    expect(cleanDemoScript({ useCaseId: id(1) })).toEqual([])
    expect(cleanDemoScript(Array.from({ length: DEMO_SCRIPT_MAX + 5 }, (_, n) => item(n + 1)))).toHaveLength(DEMO_SCRIPT_MAX)
  })
})

describe('scriptForProducts', () => {
  const useCases = [{ id: id(1), productId: 'a' }, { id: id(2), productId: 'b' }]

  it('drops a use case that is gone or belongs to a product no longer picked', () => {
    expect(order(scriptForProducts([item(2), item(9), item(1)], useCases, ['a']))).toEqual([1])
    expect(order(scriptForProducts([item(2), item(1)], useCases, ['a', 'b']))).toEqual([2, 1])
  })

  it('keeps skips as they are without the steps, and to the use case\'s own steps with them', () => {
    expect(scriptForProducts([item(1, [5, 6])], useCases, ['a'])).toEqual([item(1, [5, 6])])
    const steps = [{ id: id(5), useCaseId: id(1) }, { id: id(6), useCaseId: id(2) }]
    expect(scriptForProducts([item(1, [5, 6, 7])], useCases, ['a'], steps)).toEqual([item(1, [5])])
  })

  it('keeps a use case kept for All products whatever products are picked (v1.585.0)', () => {
    expect(order(scriptForProducts([item(3), item(2), item(1)], [...useCases, { id: id(3), productId: null }], ['a']))).toEqual([3, 1])
  })
})

describe('scriptedUseCaseIds', () => {
  const steps = [
    { useCaseId: id(1), role: 'opening' }, { useCaseId: id(1), role: 'core' }, { useCaseId: id(2), role: 'core' }, { useCaseId: id(3), role: 'closing' },
  ]

  it('names the picked use cases that have a main step, in the script\'s order', () => {
    expect(scriptedUseCaseIds([item(2), item(3), item(9), item(1)], steps)).toEqual([id(2), id(1)])
  })

  it('is null when the script picks nothing the demo can show, as the plan is then fitted to the meeting', () => {
    expect(scriptedUseCaseIds([], steps)).toBeNull()
    expect(scriptedUseCaseIds([item(3), item(9)], steps)).toBeNull()
  })
})

describe('scriptItemTime', () => {
  const steps = [
    { id: id(1), useCaseId: id(1), durationMinutes: 3, role: 'opening' },
    { id: id(2), useCaseId: id(1), durationMinutes: 5, role: 'core' },
    { id: id(3), useCaseId: id(1), durationMinutes: 4, role: 'core' },
    { id: id(4), useCaseId: id(2), durationMinutes: 9, role: 'core' },
  ]

  it('counts the use case\'s main steps only, less the ones unticked', () => {
    expect(scriptItemTime(id(1), steps)).toEqual({ steps: 2, kept: 2, minutes: 9 })
    expect(scriptItemTime(id(1), steps, [id(3)])).toEqual({ steps: 2, kept: 1, minutes: 5 })
    expect(scriptItemTime(id(9), steps)).toEqual({ steps: 0, kept: 0, minutes: 0 })
  })
})

describe('isRecommendedUseCase', () => {
  const useCase = { outcomeKeys: ['evaluation' as const], outcomes: [{ id: 'o1', label: 'Fewer tickets' }], painIds: ['p1'] }
  const none = { painId: null, outcomeKeys: [], outcomeIds: [] }

  it('is recommended when it serves an expected outcome or answers the pain', () => {
    expect(isRecommendedUseCase(useCase, none)).toBe(false)
    expect(isRecommendedUseCase(useCase, { ...none, painId: 'p1' })).toBe(true)
    expect(isRecommendedUseCase(useCase, { ...none, painId: 'p2' })).toBe(false)
    expect(isRecommendedUseCase(useCase, { ...none, outcomeKeys: ['decision', 'evaluation'] })).toBe(true)
    expect(isRecommendedUseCase(useCase, { ...none, outcomeIds: ['o1'] })).toBe(true)
  })
})

describe('changing a script', () => {
  const script = [item(1), item(2, [7]), item(3)]

  it('adds at the end or at a place, and never twice', () => {
    expect(order(scriptWith(script, id(4)))).toEqual([1, 2, 3, 4])
    expect(order(scriptWith(script, id(4), 0))).toEqual([4, 1, 2, 3])
    expect(order(scriptWith(script, id(4), 99))).toEqual([1, 2, 3, 4])
  })

  it('moves one already in it to where it was dropped, keeping its unticked steps', () => {
    // Dropped on the third card: lands just above it.
    expect(order(scriptWith(script, id(1), 2))).toEqual([2, 1, 3])
    expect(order(scriptWith(script, id(3), 0))).toEqual([3, 1, 2])
    expect(order(scriptWith(script, id(1), 3))).toEqual([2, 3, 1])
    expect(scriptWith(script, id(2), 0)[0]).toEqual(item(2, [7]))
  })

  it('does not grow past the limit', () => {
    const full = Array.from({ length: DEMO_SCRIPT_MAX }, (_, n) => item(n + 1))
    expect(scriptWith(full, id(999))).toHaveLength(DEMO_SCRIPT_MAX)
  })

  it('moves by the arrows and stops at either end', () => {
    expect(order(scriptMoved(script, id(2), -1))).toEqual([2, 1, 3])
    expect(order(scriptMoved(script, id(2), 1))).toEqual([1, 3, 2])
    expect(order(scriptMoved(script, id(1), -1))).toEqual([1, 2, 3])
    expect(order(scriptMoved(script, id(3), 1))).toEqual([1, 2, 3])
  })

  it('takes one out, and ticks or unticks a step of one item only', () => {
    expect(order(scriptWithout(script, id(2)))).toEqual([1, 3])
    expect(scriptWithStep(script, id(1), id(5), false)).toEqual([item(1, [5]), item(2, [7]), item(3)])
    expect(scriptWithStep(script, id(2), id(7), true)).toEqual([item(1), item(2), item(3)])
    expect(scriptWithStep(script, id(2), id(7), false)).toEqual(script)
  })
})
