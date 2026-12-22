import { describe, expect, it } from 'vitest'
import { ADMIN_CATEGORIES, VISITOR_ADMIN_SECTIONS, canOpenAdminSection, type Section } from './adminSections.js'
import type { CurrentUser } from '../hooks/useCurrentUser.js'

const ALL: Section[] = ADMIN_CATEGORIES.flatMap((c) => c.items)
const user = (over: Partial<CurrentUser>): CurrentUser => ({ isAppAdmin: false, ...over }) as CurrentUser

describe('Admin sections for a demo visitor', () => {
  const visitor = user({ signedInWithAccessLink: true })

  it('shows every section but these, so a new one needs a decision', () => {
    const hidden = ALL.filter((key) => !canOpenAdminSection(visitor, key))
    expect([...hidden].sort()).toEqual(['audit_log', 'backup', 'crm_sync', 'db_health', 'demo_data', 'login_history', 'role_management', 'users'])
  })

  it('lists only sections that are in the menu', () => {
    expect(VISITOR_ADMIN_SECTIONS.filter((key) => !ALL.includes(key))).toEqual([])
  })

  it('leaves everyone else as they were', () => {
    expect(canOpenAdminSection(user({ permissions: { 'admin.integrations': true } }), 'audit_log')).toBe(false)
    expect(canOpenAdminSection(user({ isAppAdmin: true }), 'audit_log')).toBe(true)
  })
})
