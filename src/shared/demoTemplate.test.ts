import { describe, it, expect } from 'vitest'
import { demoTemplateChoices, sortDemoTemplates } from './demoTemplate.js'
import type { DemoPain } from './demoContent.js'

const ref = (id: string) => ({ id, name: `Product ${id}`, icon: null, iconColor: null })
const pain = (id: string, productIds: string[] | 'all'): DemoPain => ({
  id, label: `Pain ${id}`, allProducts: productIds === 'all', productIds: productIds === 'all' ? [] : productIds, updatedAt: '',
})
const template = {
  products: [ref('a'), ref('b'), ref('c')], meetingMinutes: 45, painId: 'p1', roles: ['CISO'],
  expectedOutcomes: ['proposal', 'other'] as ('proposal' | 'other')[], expectedOutcomeOther: 'A pilot', notes: 'Lead with restore.',
}

describe('demoTemplateChoices', () => {
  it('picks the team\'s Subtype of the template\'s name, whatever its case', () => {
    const subtypes = [{ id: 's1', name: 'Technical Demo' }, { id: 's2', name: 'Executive Demo' }]
    const pick = (subtypeName: string | null) => demoTemplateChoices({ ...template, subtypeName }, ['a'], [], 4, undefined, subtypes).subtypeId
    expect(pick(' executive demo ')).toBe('s2')
    expect(pick('Workshop')).toBeNull()
    expect(pick(null)).toBeNull()
    // A template saved before Subtypes, and a team that offers none.
    expect(demoTemplateChoices(template, ['a'], [], 4).subtypeId).toBeNull()
    expect(demoTemplateChoices({ ...template, subtypeName: 'Technical Demo' }, ['a'], [], 4).subtypeId).toBeNull()
  })

  it('keeps the products the team can plan with, in order, and names the rest', () => {
    const out = demoTemplateChoices(template, ['c', 'a'], [pain('p1', ['a'])], 4)
    expect(out.productIds).toEqual(['a', 'c'])
    expect(out.skippedProducts).toEqual(['Product b'])
    expect(out).toMatchObject({ meetingMinutes: 45, painId: 'p1', roles: ['CISO'], expectedOutcomeOther: 'A pilot', notes: 'Lead with restore.' })
  })

  it('drops a pain that no longer applies and products past the limit', () => {
    const out = demoTemplateChoices(template, ['a', 'b', 'c'], [pain('p1', ['c'])], 2)
    expect(out.productIds).toEqual(['a', 'b'])
    expect(out.skippedProducts).toEqual(['Product c'])
    expect(out.painId).toBeNull()
    expect(demoTemplateChoices(template, ['a'], [pain('p1', 'all')], 4).painId).toBe('p1')
    expect(demoTemplateChoices(template, ['a'], [], 4).painId).toBeNull()
  })

  it('keeps the meeting\'s own length when one is given', () => {
    expect(demoTemplateChoices(template, ['a'], [], 4, 30).meetingMinutes).toBe(30)
    expect(demoTemplateChoices(template, ['a'], [], 4, null).meetingMinutes).toBeNull()
    expect(demoTemplateChoices(template, ['a'], [], 4).meetingMinutes).toBe(45)
  })

  it('clears the other-outcome text when "other" is not picked', () => {
    expect(demoTemplateChoices({ ...template, expectedOutcomes: ['proposal'] }, ['a'], [], 4).expectedOutcomeOther).toBe('')
  })
})

describe('sortDemoTemplates', () => {
  it('lists personal, then team, then system, each by name', () => {
    const list = [{ scope: 'system', name: 'B' }, { scope: 'team', name: 'Z' }, { scope: 'personal', name: 'M' }, { scope: 'system', name: 'A' }] as const
    expect(sortDemoTemplates(list).map((t) => `${t.scope}:${t.name}`)).toEqual(['personal:M', 'team:Z', 'system:A', 'system:B'])
  })
})

describe('demoTemplateChoices and added outcomes (v1.537.0)', () => {
  it('keeps only the template outcomes still offered for the products that remain', () => {
    const outcome = (id: string, allProducts: boolean, productIds: string[]) => ({ id, label: id, allProducts, productIds, updatedAt: '' })
    const outcomes = [outcome('every', true, []), outcome('for-a', false, ['a']), outcome('for-b', false, ['b'])]
    const withOutcomes = { ...template, customOutcomes: [{ id: 'every', label: 'Every' }, { id: 'for-a', label: 'A' }, { id: 'for-b', label: 'B' }, { id: 'deleted', label: 'Gone' }] }
    expect(demoTemplateChoices(withOutcomes, ['a'], [], 4, undefined, [], outcomes).customOutcomeIds).toEqual(['every', 'for-a'])
    expect(demoTemplateChoices(template, ['a'], [], 4).customOutcomeIds).toEqual([])
  })

  it('keeps the added questions that still exist for the products that remain', () => {
    const questions = [{ id: 'q-a', productId: 'a' }, { id: 'q-b', productId: 'b' }]
    const withQuestions = { ...template, discoveryAdded: ['q-a', 'q-b', 'q-gone'] }
    expect(demoTemplateChoices(withQuestions, ['a'], [], 4, undefined, [], [], questions).discoveryAdded).toEqual(['q-a'])
    expect(demoTemplateChoices(template, ['a'], [], 4).discoveryAdded).toEqual([])
  })

  it('keeps the script items whose use case is still on offer for the products that remain (v1.570.0)', () => {
    const useCases = [{ id: 'u-a', productId: 'a' }, { id: 'u-b', productId: 'b' }]
    const withScript = { ...template, script: [{ useCaseId: 'u-b', skipStepIds: [] }, { useCaseId: 'u-gone', skipStepIds: [] }, { useCaseId: 'u-a', skipStepIds: ['s1'] }] }
    expect(demoTemplateChoices(withScript, ['a'], [], 4, undefined, [], [], [], useCases).script).toEqual([{ useCaseId: 'u-a', skipStepIds: ['s1'] }])
    expect(demoTemplateChoices(template, ['a'], [], 4).script).toEqual([])
  })
})
