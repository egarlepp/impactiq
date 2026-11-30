import { describe, it, expect } from 'vitest'
import { cleanDiscoveryOptions, discoveryOptionsProblem, isDiscoveryImpactType } from './demoContent.js'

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
