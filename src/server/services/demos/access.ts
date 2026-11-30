import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { rolePermissions, teamMembers, users } from '../../../../drizzle/schema.js'

// Who can use the Demos page and whose demos they see (docs/demos.md, phase 3).
// - The page needs Role Management's "demos" key (App Admins and team "admin"
//   members always have it), the same union across a person's roles that
//   /auth/me uses to show the page.
// - A demo is seen by the person who planned it, by an App Admin, and by a
//   leader, team admin or admin of the demo's team (or of any team, with
//   can-see-all-teams). Only the owner changes it.

export const DEMOS_PAGE_KEY = 'demos'
const LEADER_ROLES: readonly string[] = ['leader', 'team_admin', 'admin']

export interface DemosAccess {
  hasPage: boolean
  isAppAdmin: boolean
  /** Teams whose demos the caller sees as a leader; 'all' for an App Admin or a leader who can see all teams. */
  leads: string[] | 'all'
}

export function decideDemosAccess(input: {
  isAppAdmin: boolean
  canSeeAllTeams: boolean
  memberships: readonly { teamId: string; role: string }[]
  grantedRoles: readonly string[]
}): DemosAccess {
  if (input.isAppAdmin) return { hasPage: true, isAppAdmin: true, leads: 'all' }
  const roles = new Set(input.memberships.map((m) => m.role))
  const hasPage = roles.has('admin') || input.grantedRoles.some((r) => roles.has(r))
  const leaderTeams = input.memberships.filter((m) => LEADER_ROLES.includes(m.role)).map((m) => m.teamId)
  return {
    hasPage,
    isAppAdmin: false,
    leads: input.canSeeAllTeams && leaderTeams.length > 0 ? 'all' : leaderTeams,
  }
}

export async function demosAccess(userId: string): Promise<DemosAccess> {
  const [caller] = await db.select({ isAppAdmin: users.isAppAdmin, canSeeAllTeams: users.canSeeAllTeams })
    .from(users).where(eq(users.id, userId)).limit(1)
  if (caller?.isAppAdmin) return decideDemosAccess({ isAppAdmin: true, canSeeAllTeams: true, memberships: [], grantedRoles: [] })
  const memberships = await db.select({ teamId: teamMembers.teamId, role: teamMembers.role })
    .from(teamMembers).where(eq(teamMembers.userId, userId))
  const roles = [...new Set(memberships.map((m) => m.role))]
  const grants = roles.length === 0 ? [] : await db.select({ role: rolePermissions.role }).from(rolePermissions)
    .where(and(inArray(rolePermissions.role, roles), eq(rolePermissions.pageKey, DEMOS_PAGE_KEY), eq(rolePermissions.hasAccess, true)))
  return decideDemosAccess({
    isAppAdmin: false,
    canSeeAllTeams: !!caller?.canSeeAllTeams,
    memberships,
    grantedRoles: grants.map((g) => g.role),
  })
}

/** Whether the caller leads at least one team, so the page offers "Team demos". */
export const leadsAnyTeam = (access: DemosAccess): boolean => access.leads === 'all' || access.leads.length > 0

export function canSeeDemo(access: DemosAccess, callerId: string, demo: { userId: string; teamId: string }): boolean {
  if (demo.userId === callerId) return true
  return access.leads === 'all' || access.leads.includes(demo.teamId)
}
