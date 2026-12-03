import { describe, expect, it } from 'vitest'
import { groupDemoProjects, type DemoProjectRow } from './demoProjects.js'

const row = (over: Partial<DemoProjectRow>): DemoProjectRow => ({
  relatedType: 'CriteriaIQ', relatedId: '1', relatedName: 'Vault POC', status: 'In Progress', stage: null, type: 'POC',
  startDate: null, endDate: null, primaryEngineer: null, deleted: false, onOpportunity: false, opportunityName: 'Renewal',
  effortHours: 1, start: '2026-11-01T10:00:00.000Z', ...over,
})
const isC = (t: string | null) => t === 'CriteriaIQ'
const url = (id: string) => `https://criteriaiq.example.com/project/${id}`

describe('groupDemoProjects', () => {
  it('puts a Project with any activity on the Opportunity in the first list only', () => {
    const out = groupDemoProjects([
      row({ relatedId: '1', onOpportunity: false, effortHours: 2 }),
      row({ relatedId: '1', onOpportunity: true, effortHours: 1.5 }),
      row({ relatedId: '2', relatedName: 'Old pilot', opportunityName: 'First deal' }),
    ], isC, url)
    expect(out.onOpportunity.map((p) => p.name)).toEqual(['Vault POC'])
    expect(out.onOpportunity[0]).toMatchObject({ activities: 2, hours: 3.5, url: 'https://criteriaiq.example.com/project/1', source: 'criteriaiq' })
    expect(out.onAccount.map((p) => [p.name, p.opportunityName])).toEqual([['Old pilot', 'First deal']])
  })

  it('keeps a CRM Project apart from a CriteriaIQ one with the same id and gives it no link', () => {
    const out = groupDemoProjects([row({ relatedId: '7' }), row({ relatedId: '7', relatedType: 'Evaluations__c', deleted: true })], isC, url)
    expect(out.onAccount).toHaveLength(2)
    expect(out.onAccount[1]).toMatchObject({ source: 'crm', url: null, missing: true })
  })

  it('takes details from the newest activity', () => {
    const out = groupDemoProjects([row({ status: 'Won', start: '2026-12-01T00:00:00.000Z' }), row({ status: 'Planning' })], isC, url)
    expect(out.onAccount[0]).toMatchObject({ status: 'Won', lastActivity: '2026-12-01T00:00:00.000Z' })
  })
})
