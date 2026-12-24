import { describe, expect, it } from 'vitest'
import enTranslation from '../i18n/locales/en/translation.json'
import { APP_PAGES, SETTINGS_PAGE } from './appPages.js'
import { ADMIN_CATEGORIES, APP_ADMIN_ONLY, SECTION_TO_PAGE_KEY, type Section } from './adminSections.js'
import { DASHBOARD_GROUPS } from './dashboardTabs.js'
import {
  ADMIN_PARENT_KEY, DASHBOARD_PARENT_KEY, allRolePages, appAdminOnlySections, areaLevel, areaPages,
  buildRoleSections, derivedParentGrants, matchRoleAreas, visibleRoleSections,
} from './roleAreas.js'

// v1.563.0: Role Management is built from the menus. These checks fail when a
// page key the app asks about has no row, which is how the old hand-kept list
// drifted (pages with no row are denied to every role and can't be granted).

const sections = buildRoleSections()
const pages = allRolePages(sections)
const keys = pages.map((p) => p.key)
const PARENTS = [DASHBOARD_PARENT_KEY, ADMIN_PARENT_KEY]

const en: unknown = enTranslation
// Every client source file as text (Vite reads them; no file system access needed).
const SOURCES = import.meta.glob<string>(['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true })

function resolves(key: string): boolean {
  let node: unknown = en
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return false
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string'
}

describe('Role Management rows', () => {
  it('lists every page key once', () => {
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('never lists a holding page as a row', () => {
    for (const parent of PARENTS) expect(keys).not.toContain(parent)
  })

  it('has a row for every sidebar page', () => {
    for (const p of [...APP_PAGES, SETTINGS_PAGE]) {
      if (PARENTS.includes(p.pageKey)) continue
      expect(keys, p.pageKey).toContain(p.pageKey)
    }
  })

  it('has a row for every dashboard', () => {
    for (const g of DASHBOARD_GROUPS) for (const tab of g.tabs) expect(keys, tab.key).toContain(`dashboard.${tab.key}`)
  })

  it('has a row for every Admin section a role can be given, and none for the rest', () => {
    for (const section of ADMIN_CATEGORIES.flatMap((c) => c.items)) {
      const key = SECTION_TO_PAGE_KEY[section]
      if (APP_ADMIN_ONLY.includes(section)) continue
      expect(keys, section).toContain(key)
    }
    const grantable = new Set(
      (Object.keys(SECTION_TO_PAGE_KEY) as Section[]).filter((s) => !APP_ADMIN_ONLY.includes(s)).map((s) => SECTION_TO_PAGE_KEY[s]),
    )
    for (const section of appAdminOnlySections()) {
      const key = SECTION_TO_PAGE_KEY[section]
      if (!grantable.has(key)) expect(keys, section).not.toContain(key)
    }
  })

  it('has a row for every page key the client checks by name', () => {
    const asked = new Set<string>()
    for (const text of Object.values(SOURCES)) {
      for (const m of text.matchAll(/hasPermission\(\s*[\w.]+\s*,\s*'([^']+)'/g)) if (m[1]) asked.add(m[1])
    }
    expect(asked.size).toBeGreaterThan(0)
    for (const key of asked) {
      if (PARENTS.includes(key)) continue
      expect(keys, key).toContain(key)
    }
  })

  it('names every area and page with a string that exists', () => {
    const walk = (a: (typeof sections)[number]['areas'][number]): void => {
      expect(resolves(a.labelKey), a.labelKey).toBe(true)
      if (a.noteKey) expect(resolves(a.noteKey), a.noteKey).toBe(true)
      for (const p of a.pages) {
        expect(resolves(p.labelKey), p.labelKey).toBe(true)
        for (const k of p.alsoLabelKeys) expect(resolves(k), k).toBe(true)
      }
      a.children.forEach(walk)
    }
    for (const s of sections) {
      expect(resolves(s.labelKey), s.labelKey).toBe(true)
      s.areas.forEach(walk)
    }
  })

  it('gives every area at least one page', () => {
    for (const s of sections) for (const a of s.areas) expect(areaPages(a).length, a.id).toBeGreaterThan(0)
  })
})

describe('areaLevel', () => {
  it('reads all, some and none', () => {
    expect(areaLevel(3, 3)).toBe('all')
    expect(areaLevel(1, 3)).toBe('some')
    expect(areaLevel(0, 3)).toBe('none')
    expect(areaLevel(0, 0)).toBe('none')
  })
})

describe('derivedParentGrants', () => {
  it('turns a holding page on exactly when a page inside is granted', () => {
    const aDashboard = keys.find((k) => k.startsWith('dashboard.'))!
    expect(derivedParentGrants(sections, () => false)).toEqual({ [DASHBOARD_PARENT_KEY]: false, [ADMIN_PARENT_KEY]: false })
    expect(derivedParentGrants(sections, (k) => k === aDashboard)).toEqual({ [DASHBOARD_PARENT_KEY]: true, [ADMIN_PARENT_KEY]: false })
    expect(derivedParentGrants(sections, (k) => k === 'activities')).toEqual({ [DASHBOARD_PARENT_KEY]: false, [ADMIN_PARENT_KEY]: false })
    // A card on a dashboard doesn't open the Dashboard page by itself.
    expect(derivedParentGrants(sections, (k) => k === 'assessments.skill_gaps')).toEqual({ [DASHBOARD_PARENT_KEY]: false, [ADMIN_PARENT_KEY]: false })
    expect(derivedParentGrants(sections, () => true)).toEqual({ [DASHBOARD_PARENT_KEY]: true, [ADMIN_PARENT_KEY]: true })
  })
})

describe('matchRoleAreas', () => {
  const label = (key: string): string => key
  it('answers null for an empty search', () => {
    expect(matchRoleAreas(sections, '  ', label)).toBeNull()
  })
  it('finds an area by one of its pages and shows the area that holds it', () => {
    const dashboard = sections.flatMap((s) => s.areas).find((a) => a.parentKey === DASHBOARD_PARENT_KEY)!
    const child = dashboard.children[0]!
    const hits = matchRoleAreas(sections, child.pages[0]!.labelKey.toUpperCase(), label)!
    expect(hits.has(child.id)).toBe(true)
    expect(hits.has(dashboard.id)).toBe(true)
  })
  it('finds nothing for text no row has', () => {
    expect(matchRoleAreas(sections, 'zzzz-no-such-page', label)!.size).toBe(0)
  })
})

describe('visibleRoleSections', () => {
  it('draws every row while Demos is on', () => {
    expect(visibleRoleSections(sections, true)).toBe(sections)
  })
  it('leaves out the Demos page and the Demos dashboards while Demos is off, and nothing else', () => {
    const shown = allRolePages(visibleRoleSections(sections, false)).map((p) => p.key)
    const hidden = keys.filter((k) => !shown.includes(k))
    expect(hidden.sort()).toEqual(['dashboard.demoFollowThrough', 'dashboard.demoOutcomes', 'dashboard.demos', 'dashboard.demosOrphaned', 'dashboard.playbookUsage', 'demos', 'demos.coaching_patterns'])
    // Playbooks keeps its Products section with Demos off.
    expect(shown).toContain('playbooks')
  })
  it('never leaves an empty area behind', () => {
    for (const s of visibleRoleSections(sections, false)) {
      for (const a of s.areas) {
        expect(areaPages(a).length, a.id).toBeGreaterThan(0)
        for (const c of a.children) expect(areaPages(c).length, c.id).toBeGreaterThan(0)
      }
    }
  })
})
