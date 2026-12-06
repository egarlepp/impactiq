import { describe, it, expect } from 'vitest'
import { groupByHeading, isValueKind, libraryItemsForProducts, valueStatementsByKind } from './demoScriptLibrary.js'

describe('script libraries', () => {
  it('offers items naming a product first, then the ones for every product, never an orphan', () => {
    const items = [
      { id: 'all', allProducts: true, productIds: [] },
      { id: 'vault', allProducts: false, productIds: ['p1'] },
      { id: 'other', allProducts: false, productIds: ['p2'] },
      { id: 'orphan', allProducts: false, productIds: [] },
    ]
    expect(libraryItemsForProducts(items, ['p1']).map((i) => i.id)).toEqual(['vault', 'all'])
    expect(libraryItemsForProducts(items, []).map((i) => i.id)).toEqual(['all'])
  })

  it('groups under headings A to Z, any case, with no heading last and order kept inside', () => {
    const q = (id: string, groupLabel: string) => ({ id, groupLabel })
    const groups = groupByHeading([q('1', ''), q('2', 'Use'), q('3', 'compare'), q('4', 'use '), q('5', 'Compare')])
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([['compare', ['3', '5']], ['Use', ['2', '4']], ['', ['1']]])
    expect(groupByHeading([])).toEqual([])
  })

  it('splits value statements by kind', () => {
    const split = valueStatementsByKind([{ id: 'a', kind: 'technology' as const }, { id: 'b', kind: 'business' as const }])
    expect(split.business.map((v) => v.id)).toEqual(['b'])
    expect(split.technology.map((v) => v.id)).toEqual(['a'])
    expect(isValueKind('business')).toBe(true)
    expect(isValueKind('sales')).toBe(false)
  })
})
