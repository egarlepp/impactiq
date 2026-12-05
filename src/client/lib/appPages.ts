import { CalendarDays, CalendarClock, LayoutDashboard, LibraryBig, NotebookPen, History, LifeBuoy, Presentation, Settings, SlidersHorizontal, type LucideIcon } from 'lucide-react'
import { hasPermission, type CurrentUser } from '../hooks/useCurrentUser.js'
import { PLAYBOOKS_ICON, PLAYBOOKS_PAGE_KEY } from './playbookSections.js'

// v1.420.0: the app's top-level pages, shared by the sidebar (nav.tsx) and the
// header's global search so both list the same pages under the same rules.

export type NavSectionKey = 'work' | 'insights' | 'learn' | 'admin'
export const NAV_SECTIONS: NavSectionKey[] = ['work', 'insights', 'learn', 'admin']

export interface AppPage {
  to: string
  labelKey: string
  icon: LucideIcon
  // Role Management page key; the page is hidden when the user lacks it.
  pageKey: string
  section: NavSectionKey
  // True for a Demos page: hidden while Demos is switched off (Admin → Integrations → Demo Settings).
  needsDemos?: boolean
  // True for My History: shown only to App Admins until History is set up
  // (a historical import has brought in at least one event, v1.533.0).
  needsHistory?: boolean
}

export const APP_PAGES: AppPage[] = [
  { to: '/', labelKey: 'nav.activities', icon: CalendarDays, pageKey: 'activities', section: 'work' },
  // v1.492.0: Demos (docs/demos.md). Granted to every role by migration 0194;
  // shown only while Demos is on. Right under Activities in Work (v1.493.0).
  { to: '/demos', labelKey: 'nav.demos', icon: Presentation, pageKey: 'demos', section: 'work', needsDemos: true },
  // v1.504.0: Playbooks, right after Demos. One link that opens a second-tier
  // menu (lib/playbookSections.ts); today everything in it is demo content,
  // so it follows the Demos switch. No role has its page key by default.
  { to: '/playbooks', labelKey: 'nav.playbooks', icon: PLAYBOOKS_ICON, pageKey: PLAYBOOKS_PAGE_KEY, section: 'work', needsDemos: true },
  { to: '/dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard, pageKey: 'dashboard', section: 'insights' },
  // Scheduling + My Notes are registered in Role Management and seeded
  // granted for every role (migration 0093), so everyone sees them by
  // default; admins can revoke via the page-key matrix. The page still
  // self-gates detail by role server-side.
  { to: '/scheduling', labelKey: 'nav.scheduling', icon: CalendarClock, pageKey: 'scheduling', section: 'work' },
  // My Notes closes the Work section (v1.493.0).
  { to: '/notes', labelKey: 'nav.my_notes', icon: NotebookPen, pageKey: 'notes', section: 'work' },
  // v1.214.0: read-only pre-ImpactIQ Salesforce history. Seeded granted
  // for every role in migration 0111.
  { to: '/my-history', labelKey: 'nav.my_history', icon: History, pageKey: 'my_history', section: 'insights', needsHistory: true },
  // My Settings (v1.360.0) isn't a sidebar link — it's the SlidersHorizontal
  // icon button in the sidebar footer, next to Logout (SETTINGS_PAGE below).
  // v1.255.0: in-app reference for when to use each activity type. Seeded
  // granted for every role in migration 0128.
  { to: '/guide', labelKey: 'nav.guide', icon: LifeBuoy, pageKey: 'guide', section: 'learn' },
  // v1.499.0: the Demo Library (docs/demos.md), under the Guide. Same page key and switch as Demos.
  { to: '/demo-library', labelKey: 'nav.demo_library', icon: LibraryBig, pageKey: 'demos', section: 'learn', needsDemos: true },
  { to: '/admin', labelKey: 'nav.admin', icon: Settings, pageKey: 'admin', section: 'admin' },
]

export const SETTINGS_PAGE: Omit<AppPage, 'section'> = { to: '/settings', labelKey: 'nav.settings', icon: SlidersHorizontal, pageKey: 'settings' }

export function visibleAppPages(user: CurrentUser | null, demosEnabled: boolean, historySetUp: boolean): AppPage[] {
  return APP_PAGES.filter((p) =>
    hasPermission(user, p.pageKey)
    && (!p.needsDemos || demosEnabled)
    && (!p.needsHistory || historySetUp || user?.isAppAdmin === true))
}

// A link is active on its own path and anything below it (Guide on
// /guide/how-to-use), not only on an exact match. Activities also lives at
// /activities, so the root link claims that path too.
export function isNavLinkActive(to: string, pathname: string): boolean {
  if (to === '/') return pathname === '/' || pathname === '/activities' || pathname.startsWith('/activities/')
  return pathname === to || pathname.startsWith(`${to}/`)
}
