import { describe, it, expect } from 'vitest'
import {
  cleanCompetitorPoints, cleanDiscoveryOptions, cleanRescueKeywords, discoveryOptionsProblem, isDiscoveryImpactType, parseRescueKeywords,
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
