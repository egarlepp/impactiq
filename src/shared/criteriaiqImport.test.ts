import { describe, it, expect } from 'vitest'
import { testUuid } from './testIds.js'
import {
  criteriaIqImportItems, criteriaIqImportName, isCriteriaIqImportRef, matchCriteriaIqImportItem,
  type CriteriaIqImportExisting, type CriteriaIqImportSolution,
} from './criteriaiqImport.js'

const SOLUTIONS: CriteriaIqImportSolution[] = [
  { id: testUuid(1), name: 'Acme Vault', description: 'Secrets', iconName: 'ShieldCheck', components: [
    { id: testUuid(10), name: 'Cloud', description: 'Hosted' },
    { id: testUuid(11), name: 'On-premises', description: null },
  ] },
  { id: testUuid(2), name: ' Acme Lens ', description: null, iconName: null, components: [] },
]

function product(over: Partial<CriteriaIqImportExisting> & { id: string; name: string }): CriteriaIqImportExisting {
  return { family: null, moduleLabel: null, criteriaiqRef: null, ...over }
}

describe('criteriaIqImportItems', () => {
  it('makes one item per component, or one per solution without components', () => {
    const items = criteriaIqImportItems(SOLUTIONS)
    expect(items.map((i) => i.ref)).toEqual([`component:${testUuid(1)}:${testUuid(10)}`, `component:${testUuid(1)}:${testUuid(11)}`, `solution:${testUuid(2)}`])
    expect(items[0]).toMatchObject({ kind: 'component', family: 'Acme Vault', moduleLabel: 'Cloud', description: 'Hosted', iconName: 'ShieldCheck' })
    expect(items[2]).toMatchObject({ kind: 'solution', family: 'Acme Lens', moduleLabel: null })
    expect(items.every((i) => isCriteriaIqImportRef(i.ref))).toBe(true)
  })

  it('names a product by family and component', () => {
    const [cloud, , lens] = criteriaIqImportItems(SOLUTIONS)
    expect(criteriaIqImportName(cloud!)).toBe('Acme Vault - Cloud')
    expect(criteriaIqImportName(lens!)).toBe('Acme Lens')
  })
})

describe('isCriteriaIqImportRef', () => {
  it('accepts only the two ref shapes', () => {
    expect(isCriteriaIqImportRef(`solution:${testUuid(12)}`)).toBe(true)
    expect(isCriteriaIqImportRef(`component:${testUuid(1)}:${testUuid(2)}`)).toBe(true)
    for (const bad of ['solution:', 'solution:12', `solution:${testUuid(1)}:${testUuid(2)}`, `component:${testUuid(1)}`, `x:${testUuid(1)}`, `solution:${testUuid(1)} `, '']) expect(isCriteriaIqImportRef(bad)).toBe(false)
  })
})

describe('matchCriteriaIqImportItem', () => {
  const [cloud, onPrem, lens] = criteriaIqImportItems(SOLUTIONS)

  it('prefers the product already linked to the item', () => {
    const products = [product({ id: 'a', name: 'Renamed', criteriaiqRef: `component:${testUuid(1)}:${testUuid(10)}` }), product({ id: 'b', name: 'Acme Vault - Cloud' })]
    expect(matchCriteriaIqImportItem(cloud!, products)).toEqual({ state: 'linked', productId: 'a' })
  })

  it('matches one unlinked product by name, or by family and component', () => {
    expect(matchCriteriaIqImportItem(lens!, [product({ id: 'a', name: 'acme  LENS' })])).toEqual({ state: 'match', productId: 'a' })
    expect(matchCriteriaIqImportItem(onPrem!, [product({ id: 'b', name: 'Vault OP', family: 'Acme Vault', moduleLabel: 'on premises' })])).toEqual({ state: 'match', productId: 'b' })
  })

  it('guesses nothing when two products fit or the only fit is linked elsewhere', () => {
    expect(matchCriteriaIqImportItem(lens!, [product({ id: 'a', name: 'Acme Lens' }), product({ id: 'b', name: 'acme lens' })])).toEqual({ state: 'new' })
    expect(matchCriteriaIqImportItem(lens!, [product({ id: 'a', name: 'Acme Lens', criteriaiqRef: `solution:${testUuid(9)}` })])).toEqual({ state: 'new' })
  })

  it('does not match a solution to a component product of the same family', () => {
    expect(matchCriteriaIqImportItem(lens!, [product({ id: 'a', name: 'Lens Cloud', family: 'Acme Lens', moduleLabel: 'Cloud' })])).toEqual({ state: 'new' })
  })
})
