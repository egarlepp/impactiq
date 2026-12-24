import { subWeeks } from 'date-fns'
import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { users } from '../../../../drizzle/schema.js'
import { ONE_TO_ONE_PAGE_KEY, ONE_TO_ONE_WEEKS, buildOneToOnePrep, type OneToOnePrep } from '../../../shared/skillGaps.js'
import { oneToOneTeamIds } from '../aiAssessments/access.js'
import { hasPageGrant } from '../auth/pageGrant.js'
import { loadSkillScores } from './scores.js'

// 1:1 Prep (v1.622.0): one person's newest scored calls and coached demos, for
// the leaders of their team. Never for the person: loadSkillScores() leaves
// the reader's own work out, and the route refuses it. No AI call.

/** The teams in scope whose people the caller may open; none without the Role Management row. */
export async function prepTeamIds(callerId: string, teamIds: readonly string[]): Promise<string[]> {
  if (!(await hasPageGrant(callerId, ONE_TO_ONE_PAGE_KEY))) return []
  return oneToOneTeamIds(callerId, teamIds)
}

/** Null when the person has no scored work on the teams the caller leads. */
export async function loadOneToOnePrep(callerId: string, personId: string, teamIds: string[]): Promise<OneToOnePrep | null> {
  const now = new Date()
  const scores = await loadSkillScores({ teamIds, readerId: callerId, from: subWeeks(now, ONE_TO_ONE_WEEKS), to: now, memberIds: [personId] })
  if (scores.length === 0) return null
  const [person] = await db.select({ name: users.displayName }).from(users).where(eq(users.id, personId)).limit(1)
  return { ...buildOneToOnePrep(scores), name: person?.name ?? '—' }
}
