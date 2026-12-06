import { describe, it, expect } from 'vitest'
import {
  cleanCompetitorPoints, cleanDiscoveryOptions, groupOpenQuestions, cleanRescueKeywords, discoveryOptionsProblem, isDiscoveryImpactType, parseRescueKeywords,
  rescueScore, searchRescueAnswers,
} from './demoContent.js'

describe('discovery answer options', () => {
  it('trims options, drops blank ones and defaults the impact type', () => {
    expect(cleanDiscoveryOptions([
      { label: ' Spreadsheets ', impactType: 'warn', impactText: ' Lead with import ' },
      { label: '  ', impactType: 'ok', impactText: 'ignored' },
      { label: 'A tool', impactText: '' },
    ])).toEqual([
      { label: 'Spreadsheets', impactType: 'warn', impactText: 'Lead with import' },
      { label: 'A tool', impactType: 'info', impactText: '' },
    ])
  })

  it('needs two to twelve different answers', () => {
    const opt = (label: string) => ({ label, impactType: 'info' as const, impactText: '' })
    expect(discoveryOptionsProblem([opt('Yes')])).toBe('too_few')
    expect(discoveryOptionsProblem([opt('Yes'), opt('yes')])).toBe('duplicate')
    expect(discoveryOptionsProblem([opt('Yes'), opt('No')])).toBeNull()
    expect(discoveryOptionsProblem(Array.from({ length: 13 }, (_, i) => opt(`Answer ${i}`)))).toBe('too_many')
  })

  it('knows the impact types', () => {
    expect(isDiscoveryImpactType('ok')).toBe(true)
    expect(isDiscoveryImpactType('bad')).toBe(false)
  })
})

describe('competitor points', () => {
  it('trims points and drops ones with no headline', () => {
    expect(cleanCompetitorPoints([{ headline: ' Flat pricing ', detail: ' No per-seat fee ' }, { headline: ' ', detail: 'x' }, { headline: 'Open API' }]))
      .toEqual([{ headline: 'Flat pricing', detail: 'No per-seat fee' }, { headline: 'Open API', detail: '' }])
  })
})

describe('Rescue Me answers', () => {
  const pricing = { question: 'How is it priced?', keywords: ['pricing', 'per seat'], allProducts: true, productIds: [] as string[] }
  const sso = { question: 'Does it support single sign-on?', keywords: [] as string[], allProducts: false, productIds: ['p1'] }
  const audit = { question: 'Where are audit logs kept?', keywords: ['audit log', 'retention'], allProducts: false, productIds: ['p2'] }
  const orphan = { question: 'Is the old pricing still valid?', keywords: ['pricing'], allProducts: false, productIds: [] as string[] }

  it('cleans and parses keywords', () => {
    expect(cleanRescueKeywords([' Pricing ', 'pricing', '', 'Per   Seat'])).toEqual(['pricing', 'per seat'])
    expect(parseRescueKeywords('SSO, single sign-on; SAML\nokta')).toEqual(['sso', 'single sign-on', 'saml', 'okta'])
  })

  it('scores whole keywords above word overlap, and falls back to the question', () => {
    expect(rescueScore(pricing, 'what is the pricing per seat?')).toBeGreaterThan(rescueScore(pricing, 'is there a seat limit?'))
    expect(rescueScore(pricing, 'is there a seat limit?')).toBeGreaterThan(0)
    expect(rescueScore(sso, 'do you support sign-on with our identity provider?')).toBeGreaterThan(0)
    expect(rescueScore(pricing, '')).toBe(0)
    expect(rescueScore(pricing, 'tell me about uptime')).toBe(0)
  })

  it('searches a product\'s own answers and the ones for every product', () => {
    const all = [pricing, sso, audit, orphan]
    expect(searchRescueAnswers(all, 'p1', 'pricing and audit log retention').map((m) => m.entry)).toEqual([pricing])
    expect(searchRescueAnswers(all, 'p2', 'pricing and audit log retention').map((m) => m.entry)).toEqual([audit, pricing])
    expect(searchRescueAnswers(all, null, 'audit log').map((m) => m.entry)).toEqual([])
    expect(searchRescueAnswers(all, 'p2', 'pricing and audit log retention', 1)).toHaveLength(1)
  })
})

describe('demo roles and pains', () => {
  it('finds the personas a demo lists, in its order, once each and only with a profile', async () => {
    const { personasForLabels, personaHasProfile } = await import('./demoContent.js')
    const blank = { goals: '', context: '', frustrations: '' }
    const personas = [
      { label: 'IT Director', ...blank, goals: 'Supportable tools' },
      { label: 'CISO', ...blank, frustrations: 'Vague answers' },
      { label: 'Procurement', ...blank },
    ]
    expect(personaHasProfile(personas[2]!)).toBe(false)
    expect(personaHasProfile({ ...blank, context: '  x ' })).toBe(true)
    expect(personasForLabels(personas, ['ciso', 'Typed role', 'Procurement', ' it director', 'CISO']).map((p) => p.label))
      .toEqual(['CISO', 'IT Director'])
  })

  it('groups roles under headings, with no-heading roles last', async () => {
    const { groupDemoRoles } = await import('./demoContent.js')
    const groups = groupDemoRoles([
      { label: 'Procurement lead', groupLabel: '' },
      { label: 'Security architect', groupLabel: 'Security' },
      { label: 'IT director', groupLabel: 'IT' },
      { label: 'CISO', groupLabel: 'security ' },
    ])
    expect(groups.map((g) => [g.group, g.roles.map((r) => r.label)])).toEqual([
      ['IT', ['IT director']],
      ['Security', ['CISO', 'Security architect']],
      ['', ['Procurement lead']],
    ])
  })

  it('offers product pains first, then pains for every product, and never an orphan', async () => {
    const { painsForProducts } = await import('./demoContent.js')
    const pains = [
      { label: 'Too many tools', allProducts: true, productIds: [] },
      { label: 'Slow restores', allProducts: false, productIds: ['vault'] },
      { label: 'Audit findings', allProducts: false, productIds: ['vault', 'shield'] },
      { label: 'Lost with its product', allProducts: false, productIds: [] },
      { label: 'Alert noise', allProducts: false, productIds: ['shield'] },
    ]
    expect(painsForProducts(pains, ['vault']).map((p) => p.label)).toEqual(['Audit findings', 'Slow restores', 'Too many tools'])
    expect(painsForProducts(pains, []).map((p) => p.label)).toEqual(['Too many tools'])
  })
})

describe('added outcomes (v1.537.0)', () => {
  it('reads stored outcomes defensively', async () => {
    const { cleanCustomOutcomes } = await import('./demoContent.js')
    expect(cleanCustomOutcomes(null)).toEqual([])
    expect(cleanCustomOutcomes([{ id: 'a', label: 'Workshop' }, { id: 'a', label: 'Again' }, { id: 'b', label: ' ' }, { id: 3, label: 'x' }, 'c'])).toEqual([{ id: 'a', label: 'Workshop' }])
  })

  it('takes current wording, keeps a deleted one only while it was saved before, and drops unknown ids', async () => {
    const { resolveCustomOutcomes } = await import('./demoContent.js')
    const current = new Map([['a', 'Workshop (renamed)']])
    const before = [{ id: 'a', label: 'Workshop' }, { id: 'gone', label: 'Budget intro' }]
    expect(resolveCustomOutcomes(['gone', 'a', 'a', 'unknown'], current, before)).toEqual([{ id: 'gone', label: 'Budget intro' }, { id: 'a', label: 'Workshop (renamed)' }])
    expect(resolveCustomOutcomes(['gone'], current, [])).toEqual([])
  })
})

describe('open questions under their headings (v1.541.0)', () => {
  it('groups open questions by heading, first seen first, and leaves choice questions out', () => {
    const q = (id: string, kind: 'choice' | 'open', groupLabel: string) => ({ id, kind, groupLabel })
    const groups = groupOpenQuestions([
      q('a', 'open', ''), q('b', 'open', 'Value'), q('c', 'choice', 'Value'), q('d', 'open', 'Compare'), q('e', 'open', ' Value '),
    ])
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([['Value', ['b', 'e']], ['Compare', ['d']], ['', ['a']]])
    expect(groupOpenQuestions([q('c', 'choice', '')])).toEqual([])
  })
})
