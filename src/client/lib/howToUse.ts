import { Sparkles, CalendarDays, CalendarClock, Cloud, Bell, LineChart, NotebookPen, Presentation, MonitorPlay, ClipboardList, LibraryBig, FileAudio, ShieldCheck, ClipboardCheck, SlidersHorizontal, HelpCircle, Radar, type LucideIcon } from 'lucide-react'
import { PLAYBOOKS_ICON, PLAYBOOKS_PAGE_KEY } from './playbookSections.js'

// v1.420.0: the How to Use ImpactIQ manual's sections, shared by the page
// itself, the header's ? button (help for the page you're on) and the global
// search, so all three point at the same anchors.

export type HowToUseSectionId = 'overview' | 'contributor' | 'salesforce' | 'transcripts' | 'nudges' | 'leader' | 'what_changed' | 'scheduling' | 'notes'
  | 'demos' | 'demo_run' | 'demo_after' | 'demo_library' | 'playbooks' | 'admin' | 'criteriaiq' | 'settings' | 'faq'

// Icons mirror the real sidebar's own icon for each page (nav.tsx) where one
// exists — CalendarDays/CalendarClock/NotebookPen match Activities/
// Scheduling/My Notes exactly — so the table of contents reads as the same
// visual language as the app itself, not a set of icons invented for this
// page alone.
export const HOW_TO_USE_SECTIONS: { id: HowToUseSectionId; icon: LucideIcon }[] = [
  { id: 'overview', icon: Sparkles },
  { id: 'contributor', icon: CalendarDays },
  { id: 'salesforce', icon: Cloud },
  // v1.564.0: the activity drawer's Transcripts, AI Notes and Assessments tabs.
  { id: 'transcripts', icon: FileAudio },
  { id: 'nudges', icon: Bell },
  { id: 'leader', icon: LineChart },
  // v1.603.0: the dashboards' What Changed panel and its Admin settings.
  { id: 'what_changed', icon: Radar },
  { id: 'scheduling', icon: CalendarClock },
  { id: 'notes', icon: NotebookPen },
  // v1.499.0: Demos and the Demo Library. v1.564.0 split it into planning,
  // presenting, after the demo and the Library (DEMO_SECTIONS: listed only
  // while Demos is on, howToUseSections()), plus Playbooks, which holds
  // Products and so is listed either way.
  { id: 'demos', icon: Presentation },
  { id: 'demo_run', icon: MonitorPlay },
  { id: 'demo_after', icon: ClipboardList },
  { id: 'demo_library', icon: LibraryBig },
  { id: 'playbooks', icon: PLAYBOOKS_ICON },
  { id: 'admin', icon: ShieldCheck },
  // v1.453.0: setting up the CriteriaIQ link end to end, in both apps. Same
  // icon as the CriteriaIQ source on Admin → Integrations.
  { id: 'criteriaiq', icon: ClipboardCheck },
  { id: 'settings', icon: SlidersHorizontal },
  { id: 'faq', icon: HelpCircle },
]

// v1.421.0: the page a section explains, by Role Management key. Search only
// offers a section whose page the user can open; sections about the app as a
// whole (overview, Salesforce, nudges, FAQ) are for everyone.
export const HOW_TO_USE_SECTION_PAGE_KEY: Partial<Record<HowToUseSectionId, string>> = {
  contributor: 'activities',
  leader: 'dashboard',
  what_changed: 'dashboard',
  scheduling: 'scheduling',
  notes: 'notes',
  transcripts: 'activities',
  demos: 'demos',
  demo_run: 'demos',
  demo_after: 'demos',
  demo_library: 'demos',
  playbooks: PLAYBOOKS_PAGE_KEY,
  admin: 'admin',
  criteriaiq: 'admin',
  settings: 'settings',
}

/** The sections about Demos, left out while Demos is off. */
export const DEMO_SECTIONS: readonly HowToUseSectionId[] = ['demos', 'demo_run', 'demo_after', 'demo_library']

/** The manual's sections for this install: the Demos sections only while Demos is on. */
export function howToUseSections(demosEnabled: boolean): { id: HowToUseSectionId; icon: LucideIcon }[] {
  return HOW_TO_USE_SECTIONS.filter((s) => demosEnabled || !DEMO_SECTIONS.includes(s.id))
}

export function howToUseHref(id: HowToUseSectionId): string {
  return `/guide/how-to-use#howto-${id}`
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
