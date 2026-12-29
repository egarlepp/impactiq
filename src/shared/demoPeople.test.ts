import { describe, it, expect } from 'vitest'
import { cleanCustomerPeople, cleanInternalPeople, cleanPartnerPeople, cleanPresenters, demoCustomerSide, demoInternalPeople, effectivePresenters, parsePersonNames, presenterRows } from './demoPeople.js'

describe('demo people', () => {
  it('keeps customer names only for roles the demo lists, once per role', () => {
    const roles = ['Operations Manager', 'Business Analyst']
    const out = cleanCustomerPeople([
      { name: ' Dana Lee ', role: 'operations manager' },
      { name: 'Dana Lee', role: 'Operations Manager' },
      { name: 'Sam Ortiz', role: 'Business Analyst' },
      { name: 'Kim Park', role: 'CFO' },
      { name: '', role: 'Business Analyst' },
      'nonsense',
    ], roles)
    expect(out).toEqual([{ name: 'Dana Lee', role: 'Operations Manager' }, { name: 'Sam Ortiz', role: 'Business Analyst' }])
    expect(cleanCustomerPeople(null, roles)).toEqual([])
  })

  it('lists each role with its names', () => {
    expect(demoCustomerSide(['A', 'B'], [{ name: 'X', role: 'a' }, { name: 'Y', role: 'A' }])).toEqual([{ role: 'A', names: ['X', 'Y'] }, { role: 'B', names: [] }])
  })

  it('puts the presenter first, then the Rep, then added people, each once', () => {
    const added = cleanInternalPeople([{ name: 'Robin Vale', role: 'Product Manager' }, { name: 'robin vale', role: '' }, { name: 'Alex Admin', role: 'SE' }])
    expect(added).toEqual([{ name: 'Robin Vale', role: 'Product Manager' }, { name: 'Alex Admin', role: 'SE' }])
    expect(demoInternalPeople({ ownerName: 'Alex Admin', crm: { repName: 'Jordan Reyes' }, internalPeople: added })).toEqual([
      { kind: 'presenter', name: 'Alex Admin', role: '' },
      { kind: 'rep', name: 'Jordan Reyes', role: '' },
      { kind: 'added', name: 'Robin Vale', role: 'Product Manager' },
    ])
    expect(demoInternalPeople({ ownerName: 'Alex Admin', crm: { repName: 'alex admin' }, internalPeople: [] })).toEqual([{ kind: 'presenter', name: 'Alex Admin', role: '' }])
    expect(demoInternalPeople({ ownerName: 'Alex Admin', crm: null, internalPeople: [] })).toHaveLength(1)
  })

  it('splits a typed list of names', () => {
    expect(parsePersonNames('Dana Lee, Sam Ortiz;  \n Kim')).toEqual(['Dana Lee', 'Sam Ortiz', 'Kim'])
  })
})

describe('partners and presenters (v1.534.0)', () => {
  const lists = { internal: [{ name: 'Sam Rivera', role: '' }], partner: [{ name: 'Lena Ortiz', role: 'Reseller' }] }

  it('keeps each partner once', () => {
    expect(cleanPartnerPeople([{ name: 'Lena Ortiz', role: ' Reseller ' }, { name: 'lena ortiz', role: '' }, { name: ' ' }]))
      .toEqual([{ name: 'Lena Ortiz', role: 'Reseller' }])
  })

  it('keeps presenters for the demo products and people on its lists, and null as never chosen', () => {
    expect(cleanPresenters(null, ['p1'], lists)).toBeNull()
    expect(cleanPresenters('x', ['p1'], lists)).toEqual([])
    expect(cleanPresenters([
      { productId: 'p1', kind: 'owner', name: 'ignored' },
      { productId: 'p1', kind: 'internal', name: 'sam rivera' },
      { productId: 'p1', kind: 'partner', name: 'Sam Rivera' },
      { productId: 'p2', kind: 'partner', name: 'Lena Ortiz' },
      { productId: 'p1', kind: 'owner', name: '' },
      { productId: 'p1', kind: 'boss', name: '' },
    ], ['p1', 'p2'], lists)).toEqual([
      { productId: 'p1', kind: 'owner', name: '' },
      { productId: 'p1', kind: 'internal', name: 'Sam Rivera' },
      { productId: 'p2', kind: 'partner', name: 'Lena Ortiz' },
    ])
  })

  it('shows the owner on every product until presenters are chosen', () => {
    expect(effectivePresenters(null, ['p1', 'p2']).map((p) => [p.productId, p.kind])).toEqual([['p1', 'owner'], ['p2', 'owner']])
    expect(effectivePresenters([], ['p1'])).toEqual([])
  })

  it('lists each presenter once with their products, and marks partners', () => {
    const products = [{ id: 'p1', name: 'Vault' }, { id: 'p2', name: 'Gate' }]
    expect(presenterRows({ ownerName: 'Sam Rivera', presenters: null, products })).toEqual([{ name: 'Sam Rivera', partner: false, products: ['Vault', 'Gate'] }])
    expect(presenterRows({
      ownerName: 'Sam Rivera',
      presenters: [
        { productId: 'p2', kind: 'partner', name: 'Lena Ortiz' },
        { productId: 'p1', kind: 'owner', name: '' },
        { productId: 'p2', kind: 'owner', name: '' },
        { productId: 'gone', kind: 'internal', name: 'Kai Moss' },
      ],
      products,
    })).toEqual([
      { name: 'Sam Rivera', partner: false, products: ['Vault', 'Gate'] },
      { name: 'Lena Ortiz', partner: true, products: ['Gate'] },
    ])
  })
})
