import type { ComponentType } from 'react'
import type { SetupStepKey } from '../../shared/playbookSetup.js'
import { BookOpenCheck, BookOpenText, Flag, ListChecks, Flame, Gem, Goal, LibraryBig, LifeBuoy, ListTodo, MessageCircleQuestion, MessagesSquare, MonitorCheck, Package, ShieldQuestion, Swords, Target, UsersRound } from 'lucide-react'

// Playbooks (v1.504.0): the sidebar page that holds the demo content, moved
// out of Playbooks → Demo Content. One sidebar link opens a second-tier menu, like
// Admin's; the page, the header's global search and Role Management read the
// sections from here. A person needs the "playbooks" page key
// (PLAYBOOKS_PAGE_KEY), which covers every section. A later playbook that is
// not demo content gets its own group below.
// v1.562.0: Products moved here from Admin → Workplace, in a Products group
// with Documentation Sources. Products is the one section that does not need
// Demos: the Log Activity form uses products too, so with Demos off the page
// shows only the Products section (visiblePlaybookGroups()).

export const PLAYBOOKS_PAGE_KEY = 'playbooks'
export const PLAYBOOKS_ICON = BookOpenCheck

export type PlaybookSection =
  | 'setup_guide'
  | 'demo_steps'
  | 'demo_discovery'
  | 'demo_prep_steps'
  | 'demo_objections'
  | 'demo_competitors'
  | 'demo_rescue'
  | 'demo_roles'
  | 'demo_pains'
  | 'demo_outcomes'
  | 'demo_value_statements'
  | 'demo_stories'
  | 'demo_open_questions'
  | 'demo_what_came_of_it'
  | 'demo_follow_ups'
  | 'doc_sources'
  | 'products'

export const PLAYBOOK_SECTION_ICONS: Record<PlaybookSection, ComponentType<{ className?: string }>> = {
  // v1.591.0: what to write first, with live progress (components/admin/PlaybookSetupGuide.tsx).
  setup_guide: ListChecks,
  // v1.547.0: the Use Cases page (the key stays, so links to ?section=demo_steps keep working).
  demo_steps: Goal,
  demo_discovery: MessageCircleQuestion,
  // v1.638.0: Before You Share, the Green room's checklist.
  demo_prep_steps: MonitorCheck,
  demo_objections: ShieldQuestion,
  demo_competitors: Swords,
  demo_rescue: LifeBuoy,
  demo_roles: UsersRound,
  demo_pains: Flame,
  demo_outcomes: Target,
  demo_value_statements: Gem,
  demo_stories: BookOpenText,
  demo_open_questions: MessagesSquare,
  // v1.580.0: After The Demo, the lists a demo's review picks from.
  demo_what_came_of_it: Flag,
  demo_follow_ups: ListTodo,
  doc_sources: LibraryBig,
  products: Package,
}

/** The second-tier menu: group headings with their sections underneath. Section names are the `admin.sections.<key>` strings. */
// v1.541.0: grouped by when the content is used. A section added later goes in the group it serves.
export const PLAYBOOK_GROUPS: { key: string; labelKey: string; items: PlaybookSection[] }[] = [
  // v1.591.0: always first, and the page Playbooks opens on.
  {
    key: 'start_here',
    labelKey: 'admin.categories.start_here',
    items: ['setup_guide'],
  },
  // v1.594.0: second, right under the guide: a published product is the first required step, and every
  // other page's content is written for products.
  {
    key: 'products',
    labelKey: 'admin.categories.products',
    items: ['products', 'doc_sources'],
  },
  {
    key: 'plan_demo',
    labelKey: 'admin.categories.plan_demo',
    items: ['demo_roles', 'demo_pains', 'demo_outcomes', 'demo_discovery'],
  },
  {
    key: 'build_script',
    labelKey: 'admin.categories.build_script',
    items: ['demo_steps', 'demo_value_statements', 'demo_stories', 'demo_open_questions'],
  },
  {
    key: 'in_the_room',
    labelKey: 'admin.categories.in_the_room',
    items: ['demo_prep_steps', 'demo_objections', 'demo_competitors', 'demo_rescue'],
  },
  {
    key: 'after_demo',
    labelKey: 'admin.categories.after_demo',
    items: ['demo_what_came_of_it', 'demo_follow_ups'],
  },
]

/**
 * The Setup Guide step each page fills (v1.594.0). The page's "Used in" strip (demoContent/PlaybookUsedIn.tsx)
 * shows that step's "used" text and tier, so a page and the guide say the same thing. Every section but the
 * guide itself has one; playbookSections.test.ts checks it matches where the guide's step opens.
 */
export const PLAYBOOK_SECTION_STEP: Record<Exclude<PlaybookSection, 'setup_guide'>, SetupStepKey> = {
  products: 'products',
  doc_sources: 'doc_sources',
  demo_roles: 'personas',
  demo_pains: 'pains',
  demo_outcomes: 'outcomes',
  demo_discovery: 'discovery',
  demo_steps: 'use_cases',
  demo_value_statements: 'value_statements',
  demo_stories: 'stories',
  demo_open_questions: 'open_questions',
  demo_prep_steps: 'prep_steps',
  demo_objections: 'objections',
  demo_competitors: 'competitors',
  demo_rescue: 'rescue',
  demo_what_came_of_it: 'what_came_of_it',
  demo_follow_ups: 'follow_ups',
}

/** Sections that stay open with Demos off. Everything else is demo content. */
export const NON_DEMO_PLAYBOOK_SECTIONS: readonly PlaybookSection[] = ['products']

/** The groups and sections a person sees: everything with Demos on, Products alone with it off. */
export function visiblePlaybookGroups(demosEnabled: boolean): typeof PLAYBOOK_GROUPS {
  if (demosEnabled) return PLAYBOOK_GROUPS
  return PLAYBOOK_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((s) => NON_DEMO_PLAYBOOK_SECTIONS.includes(s)) }))
    .filter((g) => g.items.length > 0)
}

/** Where a link to the Products page goes. */
export const PLAYBOOK_PRODUCTS_PATH = '/playbooks?section=products'

export const DEFAULT_PLAYBOOK_SECTION: PlaybookSection = 'setup_guide'

export function isPlaybookSection(value: string | null): value is PlaybookSection {
  return value !== null && Object.prototype.hasOwnProperty.call(PLAYBOOK_SECTION_ICONS, value)
}
