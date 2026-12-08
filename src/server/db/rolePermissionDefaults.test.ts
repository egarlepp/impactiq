// pglite-backed: the copy of the default page grants (src/shared/rolePermissionDefaults.ts)
// must match what the migrations leave on an empty database.
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { rolePermissions } from '../../../drizzle/schema.js'
import { ROLE_PERMISSION_DEFAULTS, isDefaultGrant, type DefaultRole } from '../../shared/rolePermissionDefaults.js'
import { createTestDb } from './testDb.js'

const ROLES: DefaultRole[] = ['contributor', 'leader', 'team_admin']

describe('default page grants', () => {
  it('match a freshly migrated database', async () => {
    const db = await createTestDb()
    const rows = await db.select().from(rolePermissions).where(eq(rolePermissions.hasAccess, true))
    for (const role of ROLES) {
      const migrated = rows.filter((r) => r.role === role).map((r) => r.pageKey).sort()
      expect(migrated, role).toEqual([...ROLE_PERMISSION_DEFAULTS[role]].sort())
    }
  })

  it('lists no key twice and answers by role', () => {
    for (const role of ROLES) expect(new Set(ROLE_PERMISSION_DEFAULTS[role]).size, role).toBe(ROLE_PERMISSION_DEFAULTS[role].length)
    expect(isDefaultGrant('contributor', 'activities')).toBe(true)
    expect(isDefaultGrant('contributor', 'playbooks')).toBe(false)
    expect(isDefaultGrant('leader', 'no.such.page')).toBe(false)
  })
})
