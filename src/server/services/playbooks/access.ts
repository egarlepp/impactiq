import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { rolePermissions, teamMembers, users } from '../../../../drizzle/schema.js'

// Who can open Playbooks (v1.504.0): the sidebar page that holds the demo
// content (steps, discovery questions, objections, competitor cards, Rescue Me
// answers, roles and pains), moved out of Admin so it can be granted to people
// who are not admins. It needs Role Management's "playbooks" key. App Admins
// and team "admin" members always have it, the same union across a person's
// roles that /auth/me uses to show the page. No role is granted it by default.

export const PLAYBOOKS_PAGE_KEY = 'playbooks'

export function decidePlaybooksAccess(input: { isAppAdmin: boolean; roles: readonly string[]; grantedRoles: readonly string[] }): boolean {
  if (input.isAppAdmin || input.roles.includes('admin')) return true
  return input.grantedRoles.some((r) => input.roles.includes(r))
}

export async function hasPlaybooksAccess(userId: string): Promise<boolean> {
  const [caller] = await db.select({ isAppAdmin: users.isAppAdmin }).from(users).where(eq(users.id, userId)).limit(1)
  if (!caller) return false
  if (caller.isAppAdmin) return true
  const memberships = await db.select({ role: teamMembers.role }).from(teamMembers).where(eq(teamMembers.userId, userId))
  const roles = [...new Set(memberships.map((m) => m.role))]
  if (roles.length === 0) return false
  const grants = await db.select({ role: rolePermissions.role }).from(rolePermissions)
    .where(and(inArray(rolePermissions.role, roles), eq(rolePermissions.pageKey, PLAYBOOKS_PAGE_KEY), eq(rolePermissions.hasAccess, true)))
  return decidePlaybooksAccess({ isAppAdmin: false, roles, grantedRoles: grants.map((g) => g.role) })
}
