import { describe, it, expect } from 'vitest'
import {
  discoveryStepFlags, readPlanReturnTo,
  cleanDiscoveryAnswers, demoCompanyName, isInternalEmail, keepAddedFlags, newPlanPersonRow, peopleWithoutRole,
  planPeopleBody, planPeopleRows, readAttendees, timelinePartsFor, withAddedAttendees, type DemoInvitee,
  domainMatchesCompany, domainOrgLabel, initialPresenters, movePlanPersonRow, outsideDomainSides, ownerOnCall, planPresentersBody,
  presenterOptions,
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
      partnerPeople: [],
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

describe('partners (v1.534.0)', () => {
  it('reads the organization out of a domain', () => {
    expect(domainOrgLabel('acme.com')).toBe('acme')
    expect(domainOrgLabel('mail.acme.co.uk')).toBe('acme')
    expect(domainOrgLabel('northbridge-it.example')).toBe('northbridge-it')
  })

  it('matches a domain to the company name or a short form of it', () => {
    expect(domainMatchesCompany('acme.com', 'ACME Corp')).toBe(true)
    expect(domainMatchesCompany('acmecorp.com', 'ACME Corp')).toBe(true)
    expect(domainMatchesCompany('acme.co.uk', 'Acme Corporation Ltd')).toBe(true)
    expect(domainMatchesCompany('ibm.com', 'International Business Machines')).toBe(true)
    expect(domainMatchesCompany('globex-systems.com', 'Globex')).toBe(true)
    expect(domainMatchesCompany('northbridge-it.example', 'ACME Corp')).toBe(false)
    expect(domainMatchesCompany('chpartners.com', 'HP Inc')).toBe(false)
    expect(domainMatchesCompany('acme.com', null)).toBe(false)
  })

  it('puts the company domain on the customer side and other outside domains under partners', () => {
    const sides = outsideDomainSides(['a@acme.com', 'b@acme.com', 'c@northbridge-it.example'], 'ACME Corp')
    expect(Object.fromEntries(sides)).toEqual({ 'acme.com': 'customer', 'northbridge-it.example': 'partner' })
  })

  it('falls back to the domain with the most people, and to all customers on a tie', () => {
    expect(Object.fromEntries(outsideDomainSides(['a@example.com', 'b@example.com', 'c@northbridge-it.example'], 'ACME Corp')))
      .toEqual({ 'example.com': 'customer', 'northbridge-it.example': 'partner' })
    expect(Object.fromEntries(outsideDomainSides(['a@one.example', 'b@two.example'], null)))
      .toEqual({ 'one.example': 'customer', 'two.example': 'customer' })
  })

  it('sorts invitees into customer, partner and ours, keeping saved partners', () => {
    const invitees: DemoInvitee[] = [
      { name: 'Marcus Chen', email: 'marcus@acme.com', internal: false, addedInImpactIQ: false },
      { name: 'Lena Ortiz', email: 'lena@northbridge-it.example', internal: false, addedInImpactIQ: false },
      { name: 'Sam Rivera', email: 'sam@yourco.example', internal: true, addedInImpactIQ: false },
      { name: 'Nobody Mailed', email: null, internal: false, addedInImpactIQ: false },
    ]
    const rows = planPeopleRows({ customer: [], partner: [{ name: 'Kai Lund', role: 'Integrator' }], internal: [] }, invitees, 'ACME Corp')
    expect(rows.map((r) => [r.name, r.side])).toEqual([
      ['Kai Lund', 'partner'], ['Marcus Chen', 'customer'], ['Lena Ortiz', 'partner'], ['Sam Rivera', 'internal'], ['Nobody Mailed', 'customer'],
    ])
    const body = planPeopleBody(rows, [])
    expect(body.partnerPeople).toEqual([{ name: 'Kai Lund', role: 'Integrator' }, { name: 'Lena Ortiz', role: '', email: 'lena@northbridge-it.example' }])
    const moved = movePlanPersonRow(rows[1]!, 'partner')
    expect([moved.side, moved.role, moved.key]).toEqual(['partner', '', 'partner:e:marcus@acme.com'])
  })
})

describe('presenters (v1.534.0)', () => {
  const you = { name: 'Eric Example', email: 'eric@yourco.example' }
  const rows = [
    newPlanPersonRow('internal', 'Eric Example', 'eric@yourco.example'),
    newPlanPersonRow('internal', 'Sam Rivera', 'sam@yourco.example'),
    newPlanPersonRow('partner', 'Lena Ortiz', 'lena@northbridge-it.example'),
    newPlanPersonRow('customer', 'Marcus Chen', 'marcus@acme.com', 'CISO'),
  ]

  it('offers you, our side without you, and the partners; never the customer', () => {
    expect(presenterOptions(rows, you).map((o) => o.key)).toEqual(['owner', 'internal:sam rivera', 'partner:lena ortiz'])
  })

  it('knows when you are on the call', () => {
    const invite: DemoInvitee[] = [{ name: 'Eric Example', email: 'ERIC@yourco.example', internal: true, addedInImpactIQ: false }]
    expect(ownerOnCall(you, invite, null)).toBe(true)
    expect(ownerOnCall(you, [], null)).toBe(true)
    const other: DemoInvitee[] = [{ name: 'Sam Rivera', email: 'sam@yourco.example', internal: true, addedInImpactIQ: false }]
    expect(ownerOnCall(you, other, null)).toBe(false)
    expect(ownerOnCall(you, other, 'Eric Example')).toBe(true)
  })

  it('starts you on every product when you are on the call, and keeps saved presenters as they are', () => {
    expect(initialPresenters(null, ['p1', 'p2'], true)).toEqual([{ productId: 'p1', kind: 'owner', name: '' }, { productId: 'p2', kind: 'owner', name: '' }])
    expect(initialPresenters(null, ['p1'], false)).toEqual([])
    expect(initialPresenters([], ['p1'], true)).toEqual([])
  })

  it('saves presenters only for products and people still on the plan', () => {
    const options = presenterOptions(rows, you)
    expect(planPresentersBody([
      { productId: 'p1', kind: 'owner', name: '' },
      { productId: 'p1', kind: 'owner', name: '' },
      { productId: 'p1', kind: 'internal', name: 'SAM RIVERA' },
      { productId: 'p2', kind: 'partner', name: 'Lena Ortiz' },
      { productId: 'gone', kind: 'owner', name: '' },
      { productId: 'p2', kind: 'internal', name: 'Marcus Chen' },
    ], ['p1', 'p2'], options)).toEqual([
      { productId: 'p1', kind: 'owner', name: '' },
      { productId: 'p1', kind: 'internal', name: 'Sam Rivera' },
      { productId: 'p2', kind: 'partner', name: 'Lena Ortiz' },
    ])
  })
})

describe('questions added to a demo (v1.536.0)', () => {
  const A = '11111111-1111-4111-8111-111111111111'
  const B = '22222222-2222-4222-8222-222222222222'
  it('asks approved questions and only the unapproved ones the demo added', async () => {
    const { planDiscoveryQuestions } = await import('./demoPlanPage.js')
    const all = [{ id: 'old' }, { id: 'ok', approval: { approved: true } }, { id: A, approval: { approved: false } }, { id: B, approval: { approved: false } }]
    expect(planDiscoveryQuestions(all, [B]).map((q) => q.id)).toEqual(['old', 'ok', B])
  })
  it('cleans the added ids', async () => {
    const { cleanDiscoveryAdded } = await import('./demoPlanPage.js')
    expect(cleanDiscoveryAdded([A, A.toUpperCase(), 'nope', 7, B])).toEqual([A, B])
    expect(cleanDiscoveryAdded('x')).toEqual([])
  })
  it('keeps the text of answered questions, falling back to what was kept before', async () => {
    const { discoveryTextSnapshot } = await import('./demoPlanPage.js')
    expect(discoveryTextSnapshot({ [A]: 'Yes', [B]: 'No', gone: 'x' }, new Map([[A, 'Now']]), { [A]: 'Before', [B]: 'Kept', other: 'dropped' })).toEqual({ [A]: 'Now', [B]: 'Kept' })
  })
})
