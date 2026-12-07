import { describe, expect, it } from 'vitest'
import { readdirSync } from 'node:fs'
import { CHANGELOG, type ChangelogEntry } from './changelog.js'
import { isChangelogCategory } from './changelogCategories.js'
import {
  CHANGELOG_ARCHIVE_LAST,
  compareVersions,
  mergeChangelog,
  missingReleaseVersions,
  newestVersion,
  versionFromChangelogFile,
} from './changelogFiles.js'

const RELEASE_DIR = new URL('./changelog/', import.meta.url)

async function loadReleaseFiles(): Promise<Array<{ name: string; entry: ChangelogEntry }>> {
  const names = readdirSync(RELEASE_DIR).filter((n) => n.endsWith('.ts'))
  return Promise.all(names.map(async (name) => ({
    name,
    entry: ((await import(new URL(name, RELEASE_DIR).href)) as { default: ChangelogEntry }).default,
  })))
}

describe('versionFromChangelogFile', () => {
  it('reads the version from a source or built file name, or a path', () => {
    expect(versionFromChangelogFile('1.556.0.ts')).toBe('1.556.0')
    expect(versionFromChangelogFile('1.556.10.js')).toBe('1.556.10')
    expect(versionFromChangelogFile('../../shared/changelog/1.600.2.ts')).toBe('1.600.2')
  })

  it('ignores anything else', () => {
    expect(versionFromChangelogFile('1.556.0.d.ts')).toBeNull()
    expect(versionFromChangelogFile('1.556.0.js.map')).toBeNull()
    expect(versionFromChangelogFile('README.md')).toBeNull()
    expect(versionFromChangelogFile('v1.556.0.ts')).toBeNull()
  })
})

describe('newestVersion and mergeChangelog', () => {
  it('never goes below the archive', () => {
    expect(newestVersion([])).toBe(CHANGELOG_ARCHIVE_LAST)
    expect(newestVersion(['1.2.0'])).toBe(CHANGELOG_ARCHIVE_LAST)
    expect(newestVersion(['1.556.0', '1.600.0', '1.599.9'])).toBe('1.600.0')
  })

  it('sorts release files and the archive newest first, a release file winning a tie', () => {
    const merged = mergeChangelog(
      [{ version: '1.557.0', n: 'file' }, { version: '1.556.0', n: 'file' }, { version: '1.2.0', n: 'file' }],
      [{ version: '1.555.0', n: 'archive' }, { version: '1.2.0', n: 'archive' }],
    )
    expect(merged.map((e) => `${e.version}:${e.n}`)).toEqual(['1.557.0:file', '1.556.0:file', '1.555.0:archive', '1.2.0:file'])
  })

  it('reports out-of-order releases as missing', () => {
    expect(missingReleaseVersions(['1.556.0', '1.558.0', '1.557.0'], ['1.558.0'])).toEqual(['1.557.0', '1.556.0'])
    expect(missingReleaseVersions(['1.556.0'], ['1.556.0', '1.557.0'])).toEqual([])
  })
})

describe('the changelog archive', () => {
  it('ends at CHANGELOG_ARCHIVE_LAST and stays frozen', () => {
    expect(CHANGELOG[0]?.version).toBe(CHANGELOG_ARCHIVE_LAST)
  })
})

// Every PR adds exactly one file here (CLAUDE.md §20b). These checks are what
// the old single-file changelog got from review; now each file is checked alone.
describe('release files in src/shared/changelog/', () => {
  it('holds only <version>.ts files', () => {
    for (const name of readdirSync(RELEASE_DIR)) {
      expect(versionFromChangelogFile(name), `unexpected file ${name}`).not.toBeNull()
      expect(name.endsWith('.ts'), `${name} must be a .ts file`).toBe(true)
    }
  })

  it('names each file after its own version, newer than the archive', async () => {
    for (const { name, entry } of await loadReleaseFiles()) {
      expect(entry.version, name).toBe(versionFromChangelogFile(name))
      expect(compareVersions(entry.version, CHANGELOG_ARCHIVE_LAST), name).toBeGreaterThan(0)
    }
  })

  it('has a real date and 1 to 4 categorized highlights', async () => {
    for (const { name, entry } of await loadReleaseFiles()) {
      expect(entry.date, name).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(Number.isNaN(Date.parse(entry.date)), name).toBe(false)
      expect(entry.highlights.length, name).toBeGreaterThanOrEqual(1)
      expect(entry.highlights.length, name).toBeLessThanOrEqual(4)
      for (const item of entry.highlights) {
        expect(isChangelogCategory(item.category), `${name}: ${item.category}`).toBe(true)
        expect(item.text.trim().length, name).toBeGreaterThan(0)
      }
    }
  })
})
