import { describe, it, expect } from 'vitest'
import { cleanCustomerPeople, cleanInternalPeople, demoCustomerSide, demoInternalPeople, parsePersonNames } from './demoPeople.js'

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
