import type { ComponentType } from 'react'
import { BookOpenCheck, BookOpenText, Flame, Gem, Goal, LibraryBig, LifeBuoy, MessageCircleQuestion, MessagesSquare, ShieldQuestion, Swords, Target, UsersRound } from 'lucide-react'

// Playbooks (v1.504.0): the sidebar page that holds the demo content, moved
// out of Playbooks → Demo Content. One sidebar link opens a second-tier menu, like
// Admin's; the page, the header's global search and Role Management read the
// sections from here. A person needs the "playbooks" page key
// (PLAYBOOKS_PAGE_KEY), which covers every section. A later playbook that is
// not demo content gets its own group below.

export const PLAYBOOKS_PAGE_KEY = 'playbooks'
export const PLAYBOOKS_ICON = BookOpenCheck

export type PlaybookSection =
  | 'demo_steps'
  | 'demo_discovery'
  | 'demo_objections'
  | 'demo_competitors'
  | 'demo_rescue'
  | 'demo_roles'
  | 'demo_pains'
  | 'demo_outcomes'
  | 'demo_value_statements'
  | 'demo_stories'
  | 'demo_open_questions'
  | 'doc_sources'

export const PLAYBOOK_SECTION_ICONS: Record<PlaybookSection, ComponentType<{ className?: string }>> = {
  // v1.546.0: the Use Cases page (the key stays, so links to ?section=demo_steps keep working).
  demo_steps: Goal,
  demo_discovery: MessageCircleQuestion,
  demo_objections: ShieldQuestion,
  demo_competitors: Swords,
  demo_rescue: LifeBuoy,
  demo_roles: UsersRound,
  demo_pains: Flame,
  demo_outcomes: Target,
  demo_value_statements: Gem,
  demo_stories: BookOpenText,
  demo_open_questions: MessagesSquare,
  doc_sources: LibraryBig,
}

/** The second-tier menu: group headings with their sections underneath. Section names are the `admin.sections.<key>` strings. */
// v1.541.0: grouped by when the content is used. A section added later goes in the group it serves.
export const PLAYBOOK_GROUPS: { key: string; labelKey: string; items: PlaybookSection[] }[] = [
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
    items: ['demo_objections', 'demo_competitors', 'demo_rescue'],
  },
  {
    key: 'documentation',
    labelKey: 'admin.categories.documentation',
    items: ['doc_sources'],
  },
]

export const DEFAULT_PLAYBOOK_SECTION: PlaybookSection = 'demo_roles'

export function isPlaybookSection(value: string | null): value is PlaybookSection {
  return value !== null && Object.prototype.hasOwnProperty.call(PLAYBOOK_SECTION_ICONS, value)
}
