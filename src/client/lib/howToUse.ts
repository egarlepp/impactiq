import { CalendarCheck, MessageCircleQuestion, Rocket, Settings, Users, Sparkles, CalendarDays, CalendarClock, Cloud, Bell, LineChart, NotebookPen, Presentation, MonitorPlay, ClipboardList, LibraryBig, FileAudio, Footprints, ListVideo, ShieldCheck, ClipboardCheck, SlidersHorizontal, HelpCircle, Radar, GitCompareArrows, ListChecks, type LucideIcon } from 'lucide-react'
import { hasPermission, type CurrentUser } from '../hooks/useCurrentUser.js'
import { GUIDE_TYPE_HASH } from './activityTypeGuide.js'
import { PLAYBOOKS_ICON, PLAYBOOKS_PAGE_KEY } from './playbookSections.js'

// v1.420.0: the How to Use ImpactIQ manual's sections, shared by the page
// itself, the header's ? button (help for the page you're on) and the global
// search, so all three point at the same section.

export type HowToUseSectionId = 'overview' | 'first_day' | 'contributor' | 'activity_types' | 'distinctions' | 'salesforce' | 'transcripts' | 'nudges' | 'leader' | 'what_changed' | 'scheduling' | 'notes'
  | 'demos' | 'demo_script' | 'demo_run' | 'demo_after' | 'demo_library' | 'playbooks' | 'admin' | 'criteriaiq' | 'settings' | 'faq'

export type HowToUseGroupKey = 'start' | 'week' | 'demo' | 'lead' | 'setup' | 'help'

export interface HowToUseSection { id: HowToUseSectionId; icon: LucideIcon }
export interface HowToUseGroup { key: HowToUseGroupKey; icon: LucideIcon; sections: HowToUseSection[] }

// v1.625.0: grouped in the order a new user needs them; a new section goes in
// the group it serves. Icons mirror the real sidebar's own icon for each page
// where one exists, so the menu reads as the same visual language as the app.
export const HOW_TO_USE_GROUPS: HowToUseGroup[] = [
  {
    key: 'start',
    icon: Rocket,
    sections: [
      { id: 'overview', icon: Sparkles },
      { id: 'first_day', icon: Footprints },
      { id: 'settings', icon: SlidersHorizontal },
    ],
  },
  {
    key: 'week',
    icon: CalendarCheck,
    sections: [
      { id: 'contributor', icon: CalendarDays },
      // These two show the team's own text (Admin → Activity Types) under theirs.
      { id: 'activity_types', icon: ListChecks },
      { id: 'distinctions', icon: GitCompareArrows },
      { id: 'salesforce', icon: Cloud },
      { id: 'transcripts', icon: FileAudio },
      { id: 'notes', icon: NotebookPen },
      { id: 'nudges', icon: Bell },
      { id: 'scheduling', icon: CalendarClock },
    ],
  },
  {
    key: 'demo',
    icon: Presentation,
    sections: [
      { id: 'demo_library', icon: LibraryBig },
      { id: 'demos', icon: Presentation },
      { id: 'demo_script', icon: ListVideo },
      { id: 'demo_run', icon: MonitorPlay },
      { id: 'demo_after', icon: ClipboardList },
    ],
  },
  {
    key: 'lead',
    icon: Users,
    sections: [
      { id: 'leader', icon: LineChart },
      { id: 'what_changed', icon: Radar },
      // Holds Products, so it is listed with Demos off too.
      { id: 'playbooks', icon: PLAYBOOKS_ICON },
    ],
  },
  {
    key: 'setup',
    icon: Settings,
    sections: [
      { id: 'admin', icon: ShieldCheck },
      // Same icon as the CriteriaIQ source on Admin → Integrations.
      { id: 'criteriaiq', icon: ClipboardCheck },
    ],
  },
  { key: 'help', icon: MessageCircleQuestion, sections: [{ id: 'faq', icon: HelpCircle }] },
]

// v1.421.0: the page a section explains, by Role Management key. A section
// whose page the user can't open is left out of the manual and of search;
// sections about the app as a whole (overview, first day, CRM, nudges, FAQ)
// are for everyone.
export const HOW_TO_USE_SECTION_PAGE_KEY: Partial<Record<HowToUseSectionId, string>> = {
  contributor: 'activities',
  leader: 'dashboard',
  what_changed: 'dashboard',
  scheduling: 'scheduling',
  notes: 'notes',
  transcripts: 'activities',
  demos: 'demos',
  demo_script: 'demos',
  demo_run: 'demos',
  demo_after: 'demos',
  demo_library: 'demos',
  playbooks: PLAYBOOKS_PAGE_KEY,
  admin: 'admin',
  criteriaiq: 'admin',
  settings: 'settings',
}

/** The sections about Demos, left out while Demos is off. */
export const DEMO_SECTIONS: readonly HowToUseSectionId[] = ['demo_library', 'demos', 'demo_script', 'demo_run', 'demo_after']

/** The groups this user sees: only sections whose page they can open, the Demos ones only while Demos is on, and no empty group. */
export function visibleHowToUseGroups(user: CurrentUser | null, demosEnabled: boolean): HowToUseGroup[] {
  return HOW_TO_USE_GROUPS
    .map((g) => ({
      ...g,
      sections: g.sections.filter(({ id }) => {
        const pageKey = HOW_TO_USE_SECTION_PAGE_KEY[id]
        return (demosEnabled || !DEMO_SECTIONS.includes(id)) && (!pageKey || hasPermission(user, pageKey))
      }),
    }))
    .filter((g) => g.sections.length > 0)
}

/**
 * A section's text for this install. A passage about Demos sits between `[[demos]]` and `[[/demos]]` in every locale, and
 * the wording that takes its place while Demos is off between `[[no-demos]]` and `[[/no-demos]]`. Every reader of a
 * `how_to_use.*_body` string goes through here, so neither passage nor marker shows where it shouldn't.
 */
export function howToUseText(body: string, demosEnabled: boolean): string {
  const drop = demosEnabled ? 'no-demos' : 'demos'
  return body
    .replace(new RegExp(`\\[\\[${drop}\\]\\][\\s\\S]*?\\[\\[/${drop}\\]\\]`, 'g'), '')
    .replace(/\[\[\/?(?:no-)?demos\]\]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The section a `#howto-<id>` hash names, the activity types for a link to one type's card, or null for anything else. */
export function howToUseSectionFromHash(hash: string): HowToUseSectionId | null {
  if (hash.startsWith(GUIDE_TYPE_HASH)) return 'activity_types'
  const id = hash.startsWith('#howto-') ? hash.slice('#howto-'.length) : ''
  return HOW_TO_USE_GROUPS.flatMap((g) => g.sections).find((s) => s.id === id)?.id ?? null
}

export function howToUseHref(id: HowToUseSectionId): string {
  return `/guide#howto-${id}`
}

// Which section of the manual covers the page at this path. Pages with no
// section of their own (My History, the Guide itself, a 404) land on the overview.
export function howToUseSectionForPath(pathname: string): HowToUseSectionId {
  const first = pathname.split('/')[1] ?? ''
  switch (first) {
    case '':
    case 'activities': return 'contributor'
    case 'dashboard': return 'leader'
    case 'scheduling': return 'scheduling'
    case 'notes': return 'notes'
    // The header's ? falls back to the overview while Demos is off (the pages are not reachable then anyway).
    // /demos/:id/run is the presenter view.
    case 'demos': return pathname.split('/')[3] === 'run' ? 'demo_run' : 'demos'
    case 'demo-library': return 'demo_library'
    case 'playbooks': return 'playbooks'
    case 'admin': return 'admin'
    case 'settings': return 'settings'
    default: return 'overview'
  }
}
