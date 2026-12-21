import { describe, it, expect } from 'vitest'
import { DEMO_ACCOUNT_OKTA_PREFIX } from './demoAccount.js'
import { DEMO_OKTA_PREFIX } from './generator.js'

describe('DEMO_ACCOUNT_OKTA_PREFIX', () => {
  it('matches the prefix Demo Data gives its users', () => {
    expect(DEMO_ACCOUNT_OKTA_PREFIX).toBe(DEMO_OKTA_PREFIX)
  })
})
