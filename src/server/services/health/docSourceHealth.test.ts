// v1.554.0: Documentation Sources on App Health's Integrations tile.
import { describe, it, expect } from 'vitest'
import { docSourceHealth } from './overview.js'
import { docCallFailed } from '../docSources/callHealth.js'

const now = Date.parse('2026-12-07T12:00:00Z')
const hour = 60 * 60 * 1000

describe('docSourceHealth', () => {
  it('says nothing with no source of the admin\'s own', () => {
    expect(docSourceHealth([], undefined, now)).toEqual([])
  })

  it('names the sources whose last copy failed, three at most', () => {
    const rows = ['A', 'B', 'C', 'D'].map((name) => ({ name, status: 'error' })).concat([{ name: 'E', status: 'ok' }])
    const [l] = docSourceHealth(rows, undefined, now)
    expect(l).toEqual({ key: 'doc_sources_failed', status: 'warning', params: { count: 4, names: 'A, B, C' } })
  })

  it('otherwise reports the last GitHub or website call', () => {
    const rows = [{ name: 'Docs', status: 'ok' }]
    expect(docSourceHealth(rows, undefined, now)[0]?.key).toBe('integration_ok')
    const failed = { lastSuccessAt: new Date(now - 3 * hour), lastFailureAt: new Date(now - hour), lastError: 'HTTP 503' }
    expect(docSourceHealth(rows, failed, now)[0]).toMatchObject({ key: 'integration_call_failed', status: 'warning' })
  })
})

describe('docCallFailed', () => {
  it('counts refused keys, rate limits and server errors, not a missing page', () => {
    for (const s of [401, 403, 429, 500, 503]) expect(docCallFailed(s), String(s)).toBe(true)
    for (const s of [200, 304, 404]) expect(docCallFailed(s), String(s)).toBe(false)
  })
})
