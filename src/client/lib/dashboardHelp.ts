import { hasPermission, type CurrentUser } from '../hooks/useCurrentUser.js'
import { canOpenAdminSection, type Section } from './adminSections.js'
import type { DashboardTab } from './dashboardTabs.js'
import { PLAYBOOKS_PAGE_KEY, type PlaybookSection } from './playbookSections.js'

// The info icon beside a dashboard's title (v1.626.0): the question the
// dashboard answers, where its figures come from and where they are set up.
// The texts are `dashboard_help.tabs.<tab>.question` / `.source` / `.setup`,
// and `dashboard_help.cards.<card>.source` / `.setup` for a card whose data
// or setup differs from the rest of its page. Write them from what the route
// counts, and update them with it.

export type HelpPage = `admin:${Section}` | `playbooks:${PlaybookSection}`

/** The pages that set each dashboard up. Typed over every tab, so a new dashboard has to add a line. */
export const DASHBOARD_HELP: Record<DashboardTab, readonly HelpPage[]> = {
  heatmap: ['admin:capacity_groups', 'admin:calendars'],
  thisWeek: ['admin:capacity_groups', 'admin:calendars'],
  capacityTrend: ['admin:capacity_groups', 'admin:calendars'],
  breakdown: ['admin:activity_types'],
  subtypeBreakdown: ['admin:activity_types'],
  mix: ['admin:activity_types'],
  planVsActual: ['admin:activity_types'],
  sfDisconnected: [],
  outlookDisconnected: [],
  burn: [],
  concentration: [],
  mostExpensive: ['admin:cost_groups', 'admin:sales_stages'],
  compliance: ['admin:users'],
  lag: [],
  wow: [],
  aiAssessments: ['admin:ai_assessments'],
  demos: ['playbooks:demo_what_came_of_it'],
  demoOutcomes: ['playbooks:demo_what_came_of_it', 'admin:sales_stages'],
  demoFollowThrough: ['playbooks:demo_follow_ups'],
  playbookUsage: ['playbooks:demo_steps'],
  demosOrphaned: [],
  productsBreakdown: ['playbooks:products'],
  productFit: ['playbooks:products', 'admin:sales_stages'],
  oppRoi: ['admin:cost_groups', 'admin:sales_stages'],
  costPerAcv: ['admin:cost_groups', 'admin:sales_stages'],
  seWinRate: ['admin:sales_team_alignment', 'admin:sales_stages'],
  oneToOne: ['admin:capacity_groups', 'admin:ai_assessments', 'admin:role_management'],
  managerRollup: ['admin:cost_groups', 'admin:sales_stages'],
  sales_team_breakdown: ['admin:sales_team_alignment'],
  userLeaderboard: ['admin:cost_groups', 'admin:sales_stages'],
  teamActivityDeepDive: ['admin:activity_types', 'admin:teams', 'admin:users'],
  closedLostReview: [],
  projectCosting: ['admin:cost_groups', 'admin:integrations'],
  wonWithoutPoc: ['admin:activity_types', 'admin:integrations'],
  attachRate: ['admin:attach_rate_fields'],
  coverageGaps: ['admin:sales_team_alignment', 'admin:sales_stages'],
  historyOverview: ['admin:historical_import'],
}

/** Only cards whose data or setup differs from the rest of their page. */
export const DASHBOARD_CARD_HELP = {
  compliance_entries: [],
  attach_reps: ['admin:sales_team_alignment'],
  attach_se: ['admin:users'],
  demo_people: [],
  playbook_competitors: ['playbooks:demo_competitors'],
} as const satisfies Record<string, readonly HelpPage[]>

export type DashboardCardHelpKey = keyof typeof DASHBOARD_CARD_HELP

export function helpPageHref(page: HelpPage): string {
  const [area, section] = page.split(':')
  return `/${area}?section=${section}`
}

/** The locale key of the page's own name, as its menu shows it. */
export function helpPageLabelKey(page: HelpPage): string {
  return `admin.sections.${page.slice(page.indexOf(':') + 1)}`
}

export function canOpenHelpPage(user: CurrentUser | null, page: HelpPage): boolean {
  if (page.startsWith('playbooks:')) return hasPermission(user, PLAYBOOKS_PAGE_KEY)
  return hasPermission(user, 'admin') && canOpenAdminSection(user, page.slice('admin:'.length) as Section)
}
