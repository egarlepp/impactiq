import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { rolePermissions, teamMembers, users } from '../../../../drizzle/schema.js'

/**
 * Whether a person holds a Role Management page key, the same union across
 * their roles that /auth/me uses to show pages (hasPermission() on the
 * client): App Admins and team "admin" members always do, everyone else needs
 * one of their roles granted it. It says nothing about which teams' data the
 * person may read: scope the query as well.
 */
export async function hasPageGrant(userId: string, pageKey: string): Promise<boolean> {
  const [caller] = await db.select({ isAppAdmin: users.isAppAdmin }).from(users).where(eq(users.id, userId)).limit(1)
  if (!caller) return false
  if (caller.isAppAdmin) return true
  const memberships = await db.select({ role: teamMembers.role }).from(teamMembers).where(eq(teamMembers.userId, userId))
  const roles = [...new Set(memberships.map((m) => m.role))]
  if (roles.includes('admin')) return true
  if (roles.length === 0) return false
  const [grant] = await db.select({ role: rolePermissions.role }).from(rolePermissions)
    .where(and(inArray(rolePermissions.role, roles), eq(rolePermissions.pageKey, pageKey), eq(rolePermissions.hasAccess, true)))
    .limit(1)
  return !!grant
}
