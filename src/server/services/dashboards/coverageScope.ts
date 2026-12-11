// Whose deals a pipeline dashboard reads from crm_opportunity_coverage (the
// snapshot has no team column): the deals owned by the reps the scope's
// people are aligned to (Sales Team Alignment, either role, as Attach Rate
// reads it). A scope with no alignment at all gets every deal, and the
// answer says so; picking people narrows the reps, so a picked person with
// no reps has no deals rather than everyone's.
import { inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { crmUserAlignments, teamMembers } from '../../../../drizzle/schema.js'
import type { CoverageScope } from '../../../shared/coverageGaps.js'

export interface CoverageOwnerScope {
  scope: CoverageScope
  /** Whether a deal with this owner is in scope. */
  owns: (ownerId: string | null) => boolean
}

export async function coverageOwnerScope(teamIds: readonly string[], pickedUserIds: readonly string[]): Promise<CoverageOwnerScope> {
  const members = teamIds.length === 0 ? [] : await db
    .selectDistinct({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(inArray(teamMembers.teamId, [...teamIds]))
  const memberIds = members.map((m) => m.userId)
  const aligned = memberIds.length === 0 ? [] : await db
    .select({ userId: crmUserAlignments.userId, crmUserId: crmUserAlignments.crmUserId })
    .from(crmUserAlignments)
    .where(inArray(crmUserAlignments.userId, memberIds))
  if (aligned.length === 0 && pickedUserIds.length === 0) return { scope: 'all', owns: () => true }
  const ownerIds = new Set(aligned.filter((a) => pickedUserIds.length === 0 || pickedUserIds.includes(a.userId)).map((a) => a.crmUserId))
  return { scope: 'aligned', owns: (ownerId) => ownerId !== null && ownerIds.has(ownerId) }
}
