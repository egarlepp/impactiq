import { Gauge, Activity, Briefcase, HeartPulse, MonitorPlay, Package, DollarSign, Building2, FlaskConical, ShieldCheck, History, type LucideIcon } from 'lucide-react'
import { hasPermission, type CurrentUser } from '../hooks/useCurrentUser.js'

// The leader dashboards and their groups, shared by the Dashboard page's
// picker and the header's global search so both list the same dashboards
// under the same Role Management keys (`dashboard.<tab>`).

export type DashboardTab =
  | 'heatmap' | 'breakdown' | 'subtypeBreakdown' | 'burn'
  | 'capacityTrend' | 'thisWeek' | 'planVsActual'
  | 'compliance' | 'lag' | 'mix' | 'concentration' | 'wow'
  | 'productsBreakdown'
  | 'oppRoi' | 'costPerAcv'
  | 'managerRollup'
  | 'oneToOne'
  | 'sales_team_breakdown'
  | 'mostExpensive'
  | 'userLeaderboard'
  | 'teamActivityDeepDive'
  | 'wonWithoutPoc'
  | 'closedLostReview'
  | 'projectCosting'
  | 'attachRate'
  | 'coverageGaps'
  | 'seWinRate'
  | 'historyOverview'
  | 'sfDisconnected'
  | 'outlookDisconnected'
  | 'aiAssessments'
  | 'demos'
  | 'demosOrphaned'
  | 'productFit'
  | 'playbookUsage'
  | 'demoFollowThrough'
  | 'demoOutcomes'

export interface DashboardTabGroup {
  groupKey: string
  // Unicode symbol shown before the group label in the native <select>
  // optgroup (React icons can't render inside native select markup, so a
  // glyph is the best portable approximation).
  glyph: string
  // v1.527.0: the category's icon on the Dashboard home and side rail.
  icon: LucideIcon
  tabs: { key: DashboardTab; labelKey: string }[]
}

export const DASHBOARD_GROUPS: DashboardTabGroup[] = [
  {
    groupKey: 'leader.group.capacity',
    glyph: '⚡',
    icon: Gauge,
    tabs: [
      { key: 'heatmap', labelKey: 'leader.heatmap.title' },
      { key: 'thisWeek', labelKey: 'leader.this_week.title' },
      { key: 'capacityTrend', labelKey: 'leader.capacity_trend.title' },
    ],
  },
  {
    groupKey: 'leader.group.activity',
    glyph: '📊',
    icon: Activity,
    tabs: [
      { key: 'breakdown', labelKey: 'leader.breakdown.title' },
      { key: 'subtypeBreakdown', labelKey: 'leader.subtype_breakdown.title' },
      { key: 'mix', labelKey: 'leader.mix.title' },
      { key: 'planVsActual', labelKey: 'leader.plan_vs_actual.title' },
      { key: 'sfDisconnected', labelKey: 'leader.sf_disconnected.title' },
      { key: 'outlookDisconnected', labelKey: 'leader.outlook_disconnected.title' },
    ],
  },
  {
    groupKey: 'leader.group.accounts',
    glyph: '💼',
    icon: Briefcase,
    tabs: [
      { key: 'burn', labelKey: 'leader.burn.title' },
      { key: 'concentration', labelKey: 'leader.concentration.title' },
      { key: 'mostExpensive', labelKey: 'leader.most_expensive.title' },
    ],
  },
  {
    groupKey: 'leader.group.health',
    glyph: '❤',
    icon: HeartPulse,
    tabs: [
      { key: 'compliance', labelKey: 'leader.compliance.title' },
      { key: 'lag', labelKey: 'leader.lag.title' },
      { key: 'wow', labelKey: 'leader.wow.title' },
      { key: 'aiAssessments', labelKey: 'leader.ai_assessments.title' },
    ],
  },
  // v1.525.0: Demos (docs/demos.md), hidden while Demos is off.
  {
    groupKey: 'leader.group.demos',
    glyph: '🖥',
    icon: MonitorPlay,
    tabs: [
      { key: 'demos', labelKey: 'leader.demos_dashboard.title' },
      { key: 'demoOutcomes', labelKey: 'leader.demo_outcomes.title' },
      { key: 'demoFollowThrough', labelKey: 'leader.demo_follow_through.title' },
      { key: 'playbookUsage', labelKey: 'leader.playbook_usage.title' },
      { key: 'demosOrphaned', labelKey: 'leader.demos_orphaned.title' },
    ],
  },
  {
    groupKey: 'leader.group.products',
    glyph: '📦',
    icon: Package,
    tabs: [
      { key: 'productsBreakdown', labelKey: 'leader.products_breakdown.title' },
      { key: 'productFit', labelKey: 'leader.product_fit.title' },
    ],
  },
  {
    groupKey: 'leader.group.revenue',
    glyph: '💰',
    icon: DollarSign,
    tabs: [
      { key: 'oppRoi', labelKey: 'leader.opp_roi.title' },
      { key: 'costPerAcv', labelKey: 'leader.cost_per_acv.title' },
      { key: 'seWinRate', labelKey: 'leader.se_win_rate.title' },
    ],
  },
  {
    groupKey: 'leader.group.manager',
    glyph: '🏢',
    icon: Building2,
    tabs: [
      { key: 'oneToOne', labelKey: 'leader.one_to_one_page.title' },
      { key: 'managerRollup', labelKey: 'leader.manager_rollup.title' },
      { key: 'sales_team_breakdown', labelKey: 'leader.sales_team_breakdown.title' },
      { key: 'userLeaderboard', labelKey: 'leader.user_leaderboard.title' },
      { key: 'teamActivityDeepDive', labelKey: 'leader.team_activity_deep_dive.title' },
      { key: 'closedLostReview', labelKey: 'leader.closed_lost_review.title' },
    ],
  },
  {
    groupKey: 'leader.group.projects',
    glyph: '🧪',
    icon: FlaskConical,
    tabs: [
      { key: 'projectCosting', labelKey: 'leader.project_costing.title' },
      { key: 'wonWithoutPoc', labelKey: 'leader.won_without_poc.title' },
    ],
  },
  {
    groupKey: 'leader.group.coverage',
    glyph: '🔗',
    icon: ShieldCheck,
    tabs: [
      { key: 'attachRate', labelKey: 'leader.attach_rate.title' },
      { key: 'coverageGaps', labelKey: 'leader.coverage_gaps.title' },
    ],
  },
  // v1.214.0: pre-ImpactIQ Salesforce history. Kept in its own group and
  // fully separate from the live capacity/cost dashboards above — its hours
  // are estimates from SF scheduled meeting length, not logged effort.
  {
    groupKey: 'leader.group.history',
    glyph: '🕰',
    icon: History,
    tabs: [
      { key: 'historyOverview', labelKey: 'leader.history.title' },
    ],
  },
]

// v1.387.0: dashboards built on Projects, hidden when an App Admin turns
// Projects off (Admin → Integrations → Projects). Their routes answer 409
// then too, so hiding is never the only guard.
export const PROJECT_TABS = new Set<string>(['wonWithoutPoc', 'projectCosting'])

// v1.525.0: dashboards built on Demos, hidden while Demos is off (Admin →
// Integrations → Demo Feature). Their routes answer 409 then too.
export const DEMO_TABS = new Set<string>(['demos', 'demosOrphaned', 'demoOutcomes', 'demoFollowThrough', 'playbookUsage'])

export function isDashboardTab(value: string | null | undefined): value is DashboardTab {
  return !!value && DASHBOARD_GROUPS.some((g) => g.tabs.some((tt) => tt.key === value))
}

// The groups and dashboards this user can open: each dashboard's own grant,
// the Projects switch for the Projects dashboards and the Demos switch for
// the Demos one. Callers outside the
// Dashboard page also check the page's own `dashboard` key.
export function visibleDashboardGroups(user: CurrentUser | null, projectsOn: boolean, demosOn: boolean): DashboardTabGroup[] {
  return DASHBOARD_GROUPS.map((g) => ({
    ...g,
    tabs: g.tabs.filter((tt) => hasPermission(user, `dashboard.${tt.key}`) && (projectsOn || !PROJECT_TABS.has(tt.key)) && (demosOn || !DEMO_TABS.has(tt.key))),
  })).filter((g) => g.tabs.length > 0)
}

export function dashboardHref(tab: DashboardTab): string {
  return `/dashboard?tab=${tab}`
}

// v1.527.0: the group a dashboard belongs to (undefined for an unknown key).
export function dashboardGroupOf(tab: string): DashboardTabGroup | undefined {
  return DASHBOARD_GROUPS.find((g) => g.tabs.some((tt) => tt.key === tab))
}

export function dashboardLabelKey(tab: string): string | undefined {
  return DASHBOARD_GROUPS.flatMap((g) => g.tabs).find((tt) => tt.key === tab)?.labelKey
}
