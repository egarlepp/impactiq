import { BriefcaseBusiness, FolderCog, Gauge, ListChecks, Palette, Plug, Sparkles, Users, type LucideIcon } from 'lucide-react'
import { APP_PAGES, NAV_SECTIONS, SETTINGS_PAGE, type NavSectionKey } from './appPages.js'
import { ADMIN_CATEGORIES, APP_ADMIN_ONLY, SECTION_TO_PAGE_KEY, type Section } from './adminSections.js'
import { DASHBOARD_GROUPS, DEMO_TABS } from './dashboardTabs.js'
import { PLAYBOOK_GROUPS, PLAYBOOKS_PAGE_KEY } from './playbookSections.js'

// v1.563.0: what Role Management lists, built from the app's own menus (the
// sidebar pages, the Dashboard groups, the Admin categories), so a page that
// is added or moved shows up here by itself. Nothing in this file names a
// page that a menu does not: the exceptions are the *_FEATURES lists, the
// grants for parts of a page (a tab of the activity drawer, a card), which no
// menu lists.
// `roleAreas.test.ts` fails when a page key the app checks has
// no row here.

export type RoleKey = 'contributor' | 'leader' | 'team_admin'
export const ROLE_KEYS: RoleKey[] = ['contributor', 'leader', 'team_admin']

export interface RolePage {
  /** The Role Management page key (`role_permissions.page_key`). */
  key: string
  labelKey: string
  /** Other pages the same key opens (their label keys), shown beside the name. */
  alsoLabelKeys: string[]
  /** A part of a page rather than a page: it never opens the page that holds it (derivedParentGrants()). */
  part?: boolean
}

export interface RoleArea {
  id: string
  labelKey: string
  icon: LucideIcon
  pages: RolePage[]
  /** Sub-areas (the Dashboard categories). An area with children has no pages of its own. */
  children: RoleArea[]
  /** A fixed note under the name (a translation key). */
  noteKey?: string
  noteCount?: number
  /** Everything in the area is hidden while Demos is off. */
  needsDemos: boolean
  /** The page only shows once a historical import has brought in events. */
  needsHistory: boolean
  /**
   * The key of the page that holds the area (`dashboard`, `admin`). It is
   * never a row: a role has it exactly when it has at least one page inside
   * (derivedParentGrants()), so granting one dashboard also shows the
   * Dashboard link.
   */
  parentKey?: string
}

export interface RoleSection {
  key: NavSectionKey | 'footer'
  labelKey: string
  areas: RoleArea[]
}

/** Grants for tabs of the activity drawer. They ride with the Activities page. */
const ACTIVITY_FEATURES: RolePage[] = [
  { key: 'activities.transcripts', labelKey: 'admin.role_mgmt.page.activities_transcripts', alsoLabelKeys: [] },
  { key: 'activities.ai_notes', labelKey: 'admin.role_mgmt.page.activities_ai_notes', alsoLabelKeys: [] },
  { key: 'activities.ai_assessments', labelKey: 'admin.role_mgmt.page.activities_ai_assessments', alsoLabelKeys: [] },
]

/** Cards on a dashboard, listed right after it (`dashboard.<tab>` → its parts). */
const DASHBOARD_FEATURES: Record<string, RolePage[]> = {
  aiAssessments: [
    { key: 'assessments.skill_gaps', labelKey: 'admin.role_mgmt.page.skill_gaps', alsoLabelKeys: [], part: true },
    { key: 'assessments.one_to_one', labelKey: 'admin.role_mgmt.page.one_to_one', alsoLabelKeys: [], part: true },
  ],
}

/** Cards on a demo. They ride with the Demos page. */
const DEMO_FEATURES: RolePage[] = [
  { key: 'demos.coaching_patterns', labelKey: 'admin.role_mgmt.page.coaching_patterns', alsoLabelKeys: [] },
]

/** Cards in Playbooks. They ride with the one Playbooks switch. */
const PLAYBOOK_FEATURES: RolePage[] = [
  { key: 'playbooks.skill_coverage', labelKey: 'admin.role_mgmt.page.skill_coverage', alsoLabelKeys: [] },
]

const ADMIN_CATEGORY_ICONS: Record<string, LucideIcon> = {
  activities: ListChecks,
  people: Users,
  workplace: BriefcaseBusiness,
  integrations_cat: Plug,
  appearance: Palette,
  monitoring: Gauge,
  demo: Sparkles,
}

export const DASHBOARD_PARENT_KEY = 'dashboard'
export const ADMIN_PARENT_KEY = 'admin'

function area(a: Partial<RoleArea> & Pick<RoleArea, 'id' | 'labelKey' | 'icon'>): RoleArea {
  return { pages: [], children: [], needsDemos: false, needsHistory: false, ...a }
}

function dashboardArea(labelKey: string, icon: LucideIcon): RoleArea {
  return area({
    id: 'dashboard',
    labelKey,
    icon,
    parentKey: DASHBOARD_PARENT_KEY,
    children: DASHBOARD_GROUPS.map((g) => area({
      id: `dashboard:${g.groupKey}`,
      labelKey: g.groupKey,
      icon: g.icon,
      needsDemos: g.tabs.every((tt) => DEMO_TABS.has(tt.key)),
      pages: g.tabs.flatMap((tt) => [
        { key: `dashboard.${tt.key}`, labelKey: tt.labelKey, alsoLabelKeys: [] },
        ...(DASHBOARD_FEATURES[tt.key] ?? []),
      ]),
    })),
  })
}

/** The Admin sections of one category a role can be given, one row per page key. */
function adminPages(items: Section[]): RolePage[] {
  const pages: RolePage[] = []
  for (const s of items) {
    if (APP_ADMIN_ONLY.includes(s)) continue
    const key = SECTION_TO_PAGE_KEY[s]
    const labelKey = `admin.sections.${s}`
    const same = pages.find((p) => p.key === key)
    if (same) same.alsoLabelKeys.push(labelKey)
    else pages.push({ key, labelKey, alsoLabelKeys: [] })
  }
  return pages
}

function adminAreas(): RoleArea[] {
  return ADMIN_CATEGORIES
    .map((c) => area({
      id: `admin:${c.key}`,
      labelKey: c.labelKey,
      icon: ADMIN_CATEGORY_ICONS[c.key] ?? FolderCog,
      parentKey: ADMIN_PARENT_KEY,
      pages: adminPages(c.items),
    }))
    .filter((a) => a.pages.length > 0)
}

/** Role Management's rows: the sidebar's sections in order, then the footer's My Settings. */
export function buildRoleSections(): RoleSection[] {
  const sections: RoleSection[] = NAV_SECTIONS.map((sectionKey) => {
    if (sectionKey === 'admin') return { key: sectionKey, labelKey: 'nav.admin', areas: adminAreas() }
    const areas: RoleArea[] = []
    for (const p of APP_PAGES.filter((x) => x.section === sectionKey)) {
      if (p.pageKey === DASHBOARD_PARENT_KEY) { areas.push(dashboardArea(p.labelKey, p.icon)); continue }
      const page: RolePage = {
        key: p.pageKey,
        labelKey: p.labelKey,
        // Another sidebar page on the same key (the Demo Library rides on Demos).
        alsoLabelKeys: APP_PAGES.filter((x) => x.pageKey === p.pageKey && x.to !== p.to).map((x) => x.labelKey),
      }
      const a = area({
        id: p.pageKey,
        labelKey: p.labelKey,
        icon: p.icon,
        pages: [page],
        // Playbooks keeps its Products section while Demos is off.
        needsDemos: p.needsDemos === true && p.pageKey !== PLAYBOOKS_PAGE_KEY,
        needsHistory: p.needsHistory === true,
      })
      if (p.pageKey === 'activities') {
        a.pages.push(...ACTIVITY_FEATURES)
        a.noteKey = 'admin.role_mgmt.note_activities'
      }
      if (p.pageKey === 'demos') {
        a.pages.push(...DEMO_FEATURES)
        a.noteKey = 'admin.role_mgmt.note_demos'
      }
      if (p.pageKey === PLAYBOOKS_PAGE_KEY) {
        a.pages.push(...PLAYBOOK_FEATURES)
        a.noteKey = 'admin.role_mgmt.note_playbooks'
        a.noteCount = PLAYBOOK_GROUPS.reduce((n, g) => n + g.items.length, 0)
      }
      areas.push(a)
    }
    // A key two sidebar pages share is one row, under the first of them.
    const seen = new Set<string>()
    const unique = areas.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)))
    return { key: sectionKey, labelKey: `nav.sections.${sectionKey}`, areas: unique }
  })
  // A page whose key an earlier section already lists (Demo Library, in Learn) is not listed twice.
  const listed = new Set<string>()
  for (const s of sections) {
    s.areas = s.areas.filter((a) => (listed.has(a.id) ? false : (listed.add(a.id), true)))
  }
  sections.push({
    key: 'footer',
    labelKey: 'admin.role_mgmt.section_footer',
    areas: [area({
      id: SETTINGS_PAGE.pageKey,
      labelKey: SETTINGS_PAGE.labelKey,
      icon: SETTINGS_PAGE.icon,
      pages: [{ key: SETTINGS_PAGE.pageKey, labelKey: SETTINGS_PAGE.labelKey, alsoLabelKeys: [] }],
    })],
  })
  return sections.filter((s) => s.areas.length > 0)
}

/**
 * The rows to draw: with Demos off, the areas and dashboards that only exist
 * for Demos are left out (v1.566.0). Their grants are untouched: a save still
 * sends every page, drawn or not.
 */
export function visibleRoleSections(sections: RoleSection[], demosOn: boolean): RoleSection[] {
  if (demosOn) return sections
  const trim = (a: RoleArea): RoleArea | null => {
    if (a.needsDemos) return null
    const pages = a.pages.filter((p) => !isDemoDashboardKey(p.key))
    const children = a.children.map(trim).filter((c): c is RoleArea => c !== null)
    if (pages.length === 0 && children.length === 0) return null
    return { ...a, pages, children }
  }
  return sections
    .map((s) => ({ ...s, areas: s.areas.map(trim).filter((a): a is RoleArea => a !== null) }))
    .filter((s) => s.areas.length > 0)
}

function isDemoDashboardKey(pageKey: string): boolean {
  const prefix = `${DASHBOARD_PARENT_KEY}.`
  return pageKey.startsWith(prefix) && DEMO_TABS.has(pageKey.slice(prefix.length))
}

/** Every page of an area, its sub-areas' included. */
export function areaPages(a: RoleArea): RolePage[] {
  return [...a.pages, ...a.children.flatMap(areaPages)]
}

export function allRolePages(sections: RoleSection[]): RolePage[] {
  return sections.flatMap((s) => s.areas.flatMap(areaPages))
}

/** The Admin sections no role can be given, in menu order. */
export function appAdminOnlySections(): Section[] {
  return ADMIN_CATEGORIES.flatMap((c) => c.items).filter((s) => APP_ADMIN_ONLY.includes(s))
}

export type AreaLevel = 'all' | 'some' | 'none'

export function areaLevel(granted: number, total: number): AreaLevel {
  if (total > 0 && granted >= total) return 'all'
  return granted > 0 ? 'some' : 'none'
}

/** `role:pageKey`, the key of one grant in the page's state. */
export function grantKey(role: RoleKey, pageKey: string): string {
  return `${role}:${pageKey}`
}

/**
 * The holding pages' own keys (`dashboard`, `admin`) for one role: on exactly
 * when the role has a page inside. Saved with every change so the sidebar
 * link and the pages behind it never disagree.
 */
export function derivedParentGrants(sections: RoleSection[], has: (pageKey: string) => boolean): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const s of sections) {
    for (const a of s.areas) {
      if (!a.parentKey) continue
      out[a.parentKey] = (out[a.parentKey] ?? false) || areaPages(a).some((p) => !p.part && has(p.key))
    }
  }
  return out
}

/** Areas (and sub-areas) whose name or pages match the search, as a set of area ids. Empty query: null. */
export function matchRoleAreas(sections: RoleSection[], query: string, label: (key: string) => string): Set<string> | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const out = new Set<string>()
  const hit = (a: RoleArea): boolean => {
    const own = label(a.labelKey).toLowerCase().includes(q)
      || a.pages.some((p) => label(p.labelKey).toLowerCase().includes(q) || p.alsoLabelKeys.some((k) => label(k).toLowerCase().includes(q)))
    const kids = a.children.map(hit).some(Boolean)
    if (own || kids) out.add(a.id)
    // A parent that matches by its own name shows all its sub-areas.
    if (own) for (const c of a.children) out.add(c.id)
    return own || kids
  }
  for (const s of sections) for (const a of s.areas) hit(a)
  return out
}
