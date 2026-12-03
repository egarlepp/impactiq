import { describe, it, expect } from 'vitest'
import { isRequestDay, projectRequestExternalRef, projectRequestProblem, solutionIdOfRef, type ProjectRequestInput } from './demoProjectRequest.js'

const ok: ProjectRequestInput = { accountId: 7, solutionIds: [3], startDate: '2027-03-01', endDate: '2027-03-31', topReasons: 'Prove the sync', compellingEvent: 'Renewal in June' }

describe('a CriteriaIQ project request from a demo', () => {
  it('reads the solution out of a product\'s CriteriaIQ reference', () => {
    expect(solutionIdOfRef('solution:12')).toBe(12)
    expect(solutionIdOfRef('component:12:40')).toBe(12)
    for (const bad of [null, '', 'solution:', 'solution:0', 'component:12', 'product:12', 'solution:12:4:5']) {
      expect(solutionIdOfRef(bad)).toBeNull()
    }
  })

  it('takes only real days', () => {
    expect(isRequestDay('2027-02-28')).toBe(true)
    expect(isRequestDay('2027-02-30')).toBe(false)
    expect(isRequestDay('2027-2-3')).toBe(false)
    expect(isRequestDay(20270228)).toBe(false)
  })

  it('names the first field that is wrong', () => {
    expect(projectRequestProblem(ok)).toBeNull()
    expect(projectRequestProblem({ ...ok, accountId: 0 })).toBe('account')
    expect(projectRequestProblem({ ...ok, solutionIds: [] })).toBe('solutions')
    expect(projectRequestProblem({ ...ok, endDate: '2027-02-01' })).toBe('dates')
    expect(projectRequestProblem({ ...ok, topReasons: '  ' })).toBe('reasons')
    expect(projectRequestProblem({ ...ok, compellingEvent: 'x'.repeat(5001) })).toBe('event')
  })

  it('uses a reference CriteriaIQ accepts', () => {
    const ref = projectRequestExternalRef('0b6f1f0e-1c2d-4e3f-8a9b-0c1d2e3f4a5b')
    expect(ref).toMatch(/^[A-Za-z0-9._:/-]+$/)
    expect(ref.length).toBeLessThanOrEqual(200)
  })
})
