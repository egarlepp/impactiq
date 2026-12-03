import { describe, it, expect } from 'vitest'
import { cleanDocPaths, docSourceNextSync, normalizeDocLocation, normalizeRepoLocation, normalizeWebsiteLocation, parseDocList, splitDocSnippet, websiteLocationIsFile } from './docSources.js'

describe('normalizeRepoLocation', () => {
  it('reduces what an admin typed to owner/name', () => {
    expect(normalizeRepoLocation('acme/product-docs')).toBe('acme/product-docs')
    expect(normalizeRepoLocation(' https://github.com/acme/product-docs.git ')).toBe('acme/product-docs')
    expect(normalizeRepoLocation('https://www.github.com/acme/product-docs/tree/main/docs')).toBe('acme/product-docs')
  })

  it('refuses anything that is not a repository', () => {
    for (const bad of ['', 'acme', 'acme/', 'acme/..', 'https://example.com/acme/docs', 'ac me/docs', 'acme/docs?x=1']) {
      expect([bad, normalizeRepoLocation(bad)]).toEqual([bad, null])
    }
  })
})

describe('normalizeWebsiteLocation', () => {
  it('reduces what an admin typed to an https address without query, fragment or trailing slash', () => {
    expect(normalizeWebsiteLocation('docs.example.com')).toBe('https://docs.example.com')
    expect(normalizeWebsiteLocation(' HTTPS://Docs.Example.com/guide/?a=1#x ')).toBe('https://docs.example.com/guide')
    expect(normalizeWebsiteLocation('https://docs.example.com/llms.txt')).toBe('https://docs.example.com/llms.txt')
    expect(normalizeDocLocation('website', 'docs.example.com')).toBe('https://docs.example.com')
    expect(normalizeDocLocation('github', 'docs.example.com')).toBeNull()
  })

  it('refuses plain http, sign-in parts, ports, IP addresses and single-label hosts', () => {
    for (const bad of ['', 'http://docs.example.com', 'ftp://docs.example.com', 'https://a:b@docs.example.com', 'https://docs.example.com:444', 'https://127.0.0.1', 'https://[::1]/x', 'localhost', 'not a site']) {
      expect([bad, normalizeWebsiteLocation(bad)]).toEqual([bad, null])
    }
  })

  it('tells a folder from one file', () => {
    expect(websiteLocationIsFile('https://docs.example.com')).toBe(false)
    expect(websiteLocationIsFile('https://docs.example.md')).toBe(false)
    expect(websiteLocationIsFile('https://docs.example.com/guide')).toBe(false)
    expect(websiteLocationIsFile('https://docs.example.com/guide/llms.txt')).toBe(true)
    expect(websiteLocationIsFile('https://docs.example.com/all.MD')).toBe(true)
  })
})

describe('lists on the form', () => {
  it('splits on lines and commas, and tidies folder paths', () => {
    expect(parseDocList('docs/guides\n docs/reference , \n')).toEqual(['docs/guides', 'docs/reference'])
    expect(cleanDocPaths(['/docs/guides/', 'docs//guides', ' ', 'docs'])).toEqual(['docs/guides', 'docs'])
  })
})

describe('splitDocSnippet', () => {
  it('marks the matched words without any HTML', () => {
    expect(splitDocSnippet('uses ⟦single⟧ ⟦sign-on⟧ here')).toEqual([
      { text: 'uses ', match: false }, { text: 'single', match: true }, { text: ' ', match: false }, { text: 'sign-on', match: true }, { text: ' here', match: false },
    ])
    expect(splitDocSnippet('<b>plain</b>')).toEqual([{ text: '<b>plain</b>', match: false }])
    expect(splitDocSnippet('open ⟦never closed')).toEqual([{ text: 'open ', match: false }, { text: 'never closed', match: false }])
  })
})

describe('docSourceNextSync', () => {
  const now = new Date('2026-12-02T12:00:00Z')
  const source = { enabled: true, isSample: false, syncIntervalHours: 24, lastSyncStatus: 'ok' as const, lastSyncStartedAt: new Date('2026-12-02T06:00:00Z') }

  it('is one interval after the last copy started, and now for a source never copied', () => {
    expect(docSourceNextSync(source, now)?.toISOString()).toBe('2026-12-03T06:00:00.000Z')
    expect(docSourceNextSync({ ...source, lastSyncStartedAt: null }, now)).toEqual(now)
  })

  it('is never for a source that is off, manual, a sample or already copying', () => {
    expect(docSourceNextSync({ ...source, enabled: false }, now)).toBeNull()
    expect(docSourceNextSync({ ...source, syncIntervalHours: 0 }, now)).toBeNull()
    expect(docSourceNextSync({ ...source, isSample: true }, now)).toBeNull()
    expect(docSourceNextSync({ ...source, lastSyncStatus: 'running' }, now)).toBeNull()
  })
})
