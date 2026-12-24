// v1.566.0: the page grants a new install starts with, per role: what the
// migrations leave in `role_permissions` (has_access = true) on an empty
// database. Role Management compares against this list to mark a level as
// changed from the default and to reset a role.
//
// The list is a copy, so `rolePermissionDefaults.test.ts` (src/server/db)
// migrates an empty database and fails when the two differ: a migration that
// changes a default grant updates this file in the same PR.

export type DefaultRole = 'contributor' | 'leader' | 'team_admin'

export const ROLE_PERMISSION_DEFAULTS: Record<DefaultRole, readonly string[]> = {
  contributor: [
    'activities', 'activities.ai_notes', 'activities.transcripts', 'demos', 'demos.coaching_patterns', 'guide', 'my_history', 'notes',
    'scheduling', 'settings',
  ],
  leader: [
    'activities', 'activities.ai_assessments', 'activities.ai_notes', 'activities.transcripts',
    'admin.announcements', 'assessments.one_to_one', 'assessments.skill_gaps', 'dashboard', 'dashboard.aiAssessments', 'dashboard.attachRate', 'dashboard.breakdown',
    'dashboard.burn', 'dashboard.capacityTrend', 'dashboard.compliance', 'dashboard.concentration',
    'dashboard.costPerAcv', 'dashboard.coverageGaps', 'dashboard.demoFollowThrough', 'dashboard.demoOutcomes', 'dashboard.demos', 'dashboard.demosOrphaned', 'dashboard.heatmap',
    'dashboard.historyOverview', 'dashboard.lag', 'dashboard.managerRollup', 'dashboard.mix',
    'dashboard.mostExpensive', 'dashboard.oppRoi', 'dashboard.planVsActual', 'dashboard.playbookUsage', 'dashboard.productFit', 'dashboard.productsBreakdown',
    'dashboard.projectCosting', 'dashboard.sales_team_breakdown', 'dashboard.seWinRate', 'dashboard.subtypeBreakdown',
    'dashboard.teamActivityDeepDive', 'dashboard.thisWeek', 'dashboard.userLeaderboard', 'dashboard.wonWithoutPoc',
    'dashboard.wow', 'demos', 'demos.coaching_patterns', 'guide', 'my_history', 'notes', 'playbooks', 'playbooks.skill_coverage', 'scheduling', 'settings',
  ],
  team_admin: [
    'activities', 'activities.ai_assessments', 'activities.ai_notes', 'activities.transcripts', 'admin',
    'admin.activities_import', 'admin.activity_templates', 'admin.activity_types', 'admin.ai_notes',
    'admin.announcements', 'admin.capacity', 'admin.cost_groups', 'admin.flight_deck', 'admin.keyword_rules',
    'admin.nudge_history', 'admin.nudge_rules', 'admin.teams', 'admin.users', 'admin.what_changed', 'assessments.one_to_one', 'assessments.skill_gaps', 'dashboard',
    'dashboard.aiAssessments', 'dashboard.attachRate', 'dashboard.breakdown', 'dashboard.burn',
    'dashboard.capacityTrend', 'dashboard.compliance', 'dashboard.concentration', 'dashboard.costPerAcv', 'dashboard.coverageGaps',
    'dashboard.demoFollowThrough', 'dashboard.demoOutcomes', 'dashboard.demos', 'dashboard.demosOrphaned', 'dashboard.heatmap', 'dashboard.historyOverview', 'dashboard.lag',
    'dashboard.managerRollup', 'dashboard.mix', 'dashboard.mostExpensive', 'dashboard.oppRoi',
    'dashboard.planVsActual', 'dashboard.playbookUsage', 'dashboard.productFit', 'dashboard.productsBreakdown', 'dashboard.projectCosting',
    'dashboard.sales_team_breakdown', 'dashboard.seWinRate', 'dashboard.subtypeBreakdown', 'dashboard.teamActivityDeepDive',
    'dashboard.thisWeek', 'dashboard.userLeaderboard', 'dashboard.wonWithoutPoc', 'dashboard.wow', 'demos', 'demos.coaching_patterns', 'guide',
    'my_history', 'notes', 'playbooks', 'playbooks.skill_coverage', 'scheduling', 'settings',
  ],
}

const DEFAULT_SETS: Record<DefaultRole, ReadonlySet<string>> = {
  contributor: new Set(ROLE_PERMISSION_DEFAULTS.contributor),
  leader: new Set(ROLE_PERMISSION_DEFAULTS.leader),
  team_admin: new Set(ROLE_PERMISSION_DEFAULTS.team_admin),
}

/** Whether a new install gives the role this page. A key the list lacks is not given. */
export function isDefaultGrant(role: DefaultRole, pageKey: string): boolean {
  return DEFAULT_SETS[role].has(pageKey)
}
