import { describe, it, expect } from 'vitest'
import {
  discoveryStepFlags, readPlanReturnTo,
  cleanDiscoveryAnswers, demoCompanyName, isInternalEmail, keepAddedFlags, newPlanPersonRow, peopleWithoutRole,
  planPeopleBody, planPeopleRows, readAttendees, timelinePartsFor, withAddedAttendees, type DemoInvitee,
} from './demoPlanPage.js'

const Q1 = '11111111-1111-4111-8111-111111111111'

describe('Plan a Demo helpers', () => {
  it('names the company from the Account on the record, or the record when it is an Account', () => {
    expect(demoCompanyName({ type: 'Opportunity', name: 'Initech platform', accountName: ' Initech ' })).toBe('Initech')
    expect(demoCompanyName({ type: 'Account', name: 'Globex', accountName: null })).toBe('Globex')
    expect(demoCompanyName({ type: 'Contact', name: 'Priya Raman', accountName: null })).toBeNull()
    expect(demoCompanyName(null)).toBeNull()
  })

  it('keeps one trimmed answer per question id', () => {
    expect(cleanDiscoveryAnswers({ [Q1]: '  Spreadsheets ', nope: 'x', [Q1.replace('1', '2')]: 3 })).toEqual({ [Q1]: 'Spreadsheets' })
    expect(cleanDiscoveryAnswers(['a'])).toEqual({})
    expect(cleanDiscoveryAnswers(null)).toEqual({})
  })

  it('appends added people once, flagged, and keeps the flag through an activity edit', () => {
    const current = [{ name: 'Priya Raman', email: 'priya@initech.example' }]
    const next = withAddedAttendees(current, [{ name: 'Priya Raman' }, { name: 'Lee Chen', email: 'lee@initech.example' }, { name: '  ' }])
    expect(next).toEqual([
      { name: 'Priya Raman', email: 'priya@initech.example' },
      { name: 'Lee Chen', email: 'lee@initech.example', addedInImpactIQ: true },
    ])
    // The activity form sends names and emails only; the person added on Plan a Demo stays flagged.
    expect(keepAddedFlags([{ name: 'Lee Chen', email: 'LEE@initech.example' }, { name: 'New Person' }], next)).toEqual([
      { name: 'Lee Chen', email: 'LEE@initech.example', addedInImpactIQ: true },
      { name: 'New Person' },
    ])
    expect(readAttendees([{ name: ' ' }, 'x', { email: 'a@b.c', addedInImpactIQ: 'yes' }])).toEqual([{ email: 'a@b.c' }])
  })

  it('tells internal emails by domain', () => {
    expect(isInternalEmail('Sam@Example.com', ['example.com'])).toBe(true)
    expect(isInternalEmail('priya@initech.example', ['example.com'])).toBe(false)
    expect(isInternalEmail(null, ['example.com'])).toBe(false)
  })

  it('starts the people list from the demo, then the rest of the invite', () => {
    const invitees: DemoInvitee[] = [
      { name: 'Priya Raman', email: 'priya@initech.example', internal: false, addedInImpactIQ: false },
      { name: 'Tom Becker', email: 'tom@initech.example', internal: false, addedInImpactIQ: false },
      { name: 'Sam Ortiz', email: 'sam@example.com', internal: true, addedInImpactIQ: false },
      { name: 'Lee Chen', email: null, internal: false, addedInImpactIQ: true },
    ]
    const rows = planPeopleRows({ customer: [{ name: 'Priya Raman', role: 'Champion', email: 'priya@initech.example' }], internal: [] }, invitees)
    expect(rows.map((r) => [r.name, r.side, r.role, r.fromInvite])).toEqual([
      ['Priya Raman', 'customer', 'Champion', true],
      ['Tom Becker', 'customer', '', true],
      ['Sam Ortiz', 'internal', '', true],
      ['Lee Chen', 'customer', '', false],
    ])
    expect(peopleWithoutRole(rows).map((r) => r.name)).toEqual(['Tom Becker', 'Lee Chen'])
  })

  it('builds the roles and people the save sends', () => {
    const rows = [
      newPlanPersonRow('customer', 'Priya Raman', 'priya@initech.example', 'Champion'),
      newPlanPersonRow('customer', 'Tom Becker', null, 'champion'),
      newPlanPersonRow('customer', 'No Role', null),
      newPlanPersonRow('internal', 'Sam Ortiz', 'sam@example.com', ' SE '),
    ]
    expect(planPeopleBody(rows, ['Economic buyer', 'CHAMPION'])).toEqual({
      roles: ['Champion', 'Economic buyer'],
      customerPeople: [
        { name: 'Priya Raman', role: 'Champion', email: 'priya@initech.example' },
        { name: 'Tom Becker', role: 'Champion' },
      ],
      internalPeople: [{ name: 'Sam Ortiz', role: 'SE', email: 'sam@example.com' }],
    })
  })

  it('lights up the part of the run each card shapes', () => {
    expect(timelinePartsFor('discovery')).toEqual(['discovery'])
    expect(timelinePartsFor('meeting')).toContain('cut')
    expect(timelinePartsFor('notes')).toEqual([])
    expect(timelinePartsFor(null)).toEqual([])
  })
})

describe('discoveryStepFlags', () => {
  const steps = [
    { id: 's1', productId: 'p1', title: 'Audit trail and permissions' },
    { id: 's2', productId: 'p1', title: 'Change a workflow without a developer' },
    { id: 's3', productId: 'p1', title: 'Set the scene' },
    { id: 's4', productId: 'p2', title: 'Workflow overview' },
  ]
  const questions = [
    { id: 'q1', productId: 'p1', options: [{ label: 'Yes', impactText: 'Keep the audit trail step in.' }, { label: 'No', impactText: 'Drop the audit trail step.' }] },
    { id: 'q2', productId: 'p1', options: [{ label: 'Team', impactText: 'Spend time in the workflow builder.' }] },
  ]
  it('stars a step the picked answer names', () => {
    expect(discoveryStepFlags(steps, questions, { q1: 'Yes' }).get('s1')).toBe('stress')
  })
  it('marks a step an open question still decides', () => {
    const flags = discoveryStepFlags(steps, questions, { q1: 'Yes' })
    expect(flags.get('s2')).toBe('decide')
    expect(flags.has('s3')).toBe(false)
  })
  it('only reads questions of the step\'s own product, and ignores stop words', () => {
    const flags = discoveryStepFlags(steps, questions, {})
    expect(flags.has('s4')).toBe(false)
    expect(discoveryStepFlags([{ id: 'x', productId: 'p1', title: 'Without' }], [{ id: 'q', productId: 'p1', options: [{ label: 'a', impactText: 'without it' }] }], {}).size).toBe(0)
  })
  it('lets a stressed step win over an open question', () => {
    expect(discoveryStepFlags(steps, questions, { q2: 'Team' }).get('s2')).toBe('stress')
  })
})

describe('readPlanReturnTo', () => {
  it('takes the Activities page with its week', () => {
    expect(readPlanReturnTo({ returnTo: '/' })).toBe('/')
    expect(readPlanReturnTo({ returnTo: '/activities?startDate=2026-12-01' })).toBe('/activities?startDate=2026-12-01')
  })
  it('refuses anything else', () => {
    expect(readPlanReturnTo(null)).toBeNull()
    expect(readPlanReturnTo({ returnTo: '//evil.example' })).toBeNull()
    expect(readPlanReturnTo({ returnTo: 'https://evil.example/' })).toBeNull()
    expect(readPlanReturnTo({ returnTo: '/admin' })).toBeNull()
    expect(readPlanReturnTo({ returnTo: 42 })).toBeNull()
  })
})
