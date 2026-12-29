import { describe, expect, it } from 'vitest'
import {
  currentSetupTier, emptyContentCounts, productReadiness, setupPercent, setupProgress, setupSteps, walkthroughProductId,
  type PlaybookSetupStatus, type SetupContentCounts, type SetupProduct,
} from './playbookSetup.js'

const counts = (over: Partial<SetupContentCounts> = {}): SetupContentCounts => ({ ...emptyContentCounts(), ...over })
const product = (id: string, over: Partial<SetupProduct> = {}): SetupProduct => ({
  id, name: id, icon: null, iconColor: null, demoStatus: 'published', teamCount: 1, own: counts(), ...over,
})
const status = (over: Partial<PlaybookSetupStatus> = {}): PlaybookSetupStatus => ({
  demosEnabled: true,
  demoTypeCount: 1,
  products: [],
  shared: counts(),
  totals: counts(),
  personas: 11,
  docSources: 0,
  prepSteps: 3,
  reviewChoices: { assessment: 4, sentiment: 4, nextStep: 6, followUp: 4 },
  ...over,
})
const step = (s: PlaybookSetupStatus, key: string, productId: string | null = null) => setupSteps(s, productId).find((x) => x.key === key)!

describe('productReadiness', () => {
  it('needs published, a team and steps', () => {
    expect(productReadiness(product('a', { own: counts({ steps: 2 }) }), counts()).ready).toBe(true)
    expect(productReadiness(product('a', { demoStatus: 'draft', own: counts({ steps: 2 }) }), counts()).ready).toBe(false)
    expect(productReadiness(product('a', { teamCount: 0, own: counts({ steps: 2 }) }), counts()).ready).toBe(false)
    expect(productReadiness(product('a'), counts()).hasSteps).toBe(false)
  })

  it('counts steps kept for All products', () => {
    expect(productReadiness(product('a'), counts({ steps: 3 })).ready).toBe(true)
  })
})

describe('walkthroughProductId', () => {
  it('walks through the first published product while none is ready', () => {
    const s = status({ products: [product('draft', { demoStatus: 'draft' }), product('pub')] })
    expect(walkthroughProductId(s)).toBe('pub')
  })

  it('falls back to the first product, and stops once any product is ready', () => {
    expect(walkthroughProductId(status({ products: [product('d', { demoStatus: 'draft' })] }))).toBe('d')
    expect(walkthroughProductId(status({ products: [product('a', { own: counts({ steps: 1 }) }), product('b')] }))).toBeNull()
    expect(walkthroughProductId(status())).toBeNull()
  })
})

describe('setupSteps', () => {
  it('lists the products that block a demo, install-wide', () => {
    const s = status({ products: [product('Ready', { own: counts({ steps: 4 }) }), product('Empty'), product('Draft', { demoStatus: 'draft' })] })
    expect(step(s, 'products')).toMatchObject({ done: true, count: 2, of: 3, missing: ['Draft'] })
    expect(step(s, 'use_cases')).toMatchObject({ done: false, count: 1, of: 2, missing: ['Empty'] })
  })

  it('walks one product with its own content plus All products content', () => {
    const s = status({ products: [product('p', { own: counts({ pains: 1, useCases: 1, steps: 2 }) })], shared: counts({ pains: 2 }) })
    expect(step(s, 'pains', 'p')).toMatchObject({ done: true, count: 3 })
    expect(step(s, 'use_cases', 'p')).toMatchObject({ done: true, count: 1 })
    expect(step(s, 'products', 'p').done).toBe(true)
  })

  it('warns when a starter list a review needs was emptied', () => {
    const s = status({ reviewChoices: { assessment: 0, sentiment: 4, nextStep: 6, followUp: 4 } })
    expect(step(s, 'what_came_of_it')).toMatchObject({ done: false, warn: true })
    expect(step(status(), 'what_came_of_it')).toMatchObject({ done: true, warn: false })
  })

  it('shows the Admin settings and leaves them out of progress', () => {
    const s = status({ demosEnabled: false, demoTypeCount: 0 })
    expect(step(s, 'demos_on').done).toBe(false)
    expect(step(s, 'demo_type').done).toBe(false)
    const p = setupProgress(setupSteps(s, null))
    expect(p.total).toBe(16)
    expect(p.requiredTotal).toBe(4)
    expect(p.requiredDone).toBe(0)
  })
})

describe('currentSetupTier', () => {
  it('opens on the first tier with a step to do, and on none once all are done', () => {
    const s = status({ products: [product('Empty')] })
    expect(currentSetupTier(setupSteps(s, null))).toBe('required')
    const done = setupSteps(status(), null).map((x) => ({ ...x, done: true }))
    expect(currentSetupTier(done)).toBeNull()
    const adminLeft = done.map((x) => (x.key === 'demo_type' ? { ...x, done: false } : x))
    expect(currentSetupTier(adminLeft)).toBe('admin')
  })
})

describe('setupPercent', () => {
  it('rounds down so only a finished guide reads 100', () => {
    expect(setupPercent({ done: 14, total: 15 })).toBe(93)
    expect(setupPercent({ done: 15, total: 15 })).toBe(100)
    expect(setupPercent({ done: 0, total: 0 })).toBe(0)
  })
})
