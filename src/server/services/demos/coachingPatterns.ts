import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoAssessments, demos } from '../../../../drizzle/schema.js'
import type { DemoCriterionResult, DemoRubricResult } from '../../../shared/demoAssessment.js'
import {
  COACHING_PATTERN_DEMOS, COACHING_PATTERNS_PAGE_KEY, HIDDEN_COACHING_PATTERNS, findCoachingPatterns, type CoachingPatterns,
} from '../../../shared/skillGaps.js'
import { leadsAssessmentTeam } from '../aiAssessments/access.js'
import { hasPageGrant } from '../auth/pageGrant.js'
import { hasPlaybooksAccess } from '../playbooks/access.js'
import { skillContentFor } from '../skills/content.js'
import { skillCriteria } from '../skills/scores.js'

/**
 * Across Your Demos (v1.621.0): what keeps coming up in the presenter's newest
 * coached demos on this demo's team. Read by the same people as the rest of the
 * Coaching tab: the presenter, without a level, and the leaders of the team.
 * The route has already checked the caller may open the demo. No AI call.
 */
export async function buildCoachingPatterns(callerId: string, demo: { userId: string; teamId: string }): Promise<CoachingPatterns> {
  if (!(await hasPageGrant(callerId, COACHING_PATTERNS_PAGE_KEY))) return HIDDEN_COACHING_PATTERNS
  const isOwner = demo.userId === callerId
  const seesLevels = !isOwner && await leadsAssessmentTeam(callerId, demo.teamId)
  if (!isOwner && !seesLevels) return HIDDEN_COACHING_PATTERNS
  const rows = await db.select({ rubrics: demoAssessments.rubrics })
    .from(demoAssessments)
    .innerJoin(demos, eq(demos.id, demoAssessments.demoId))
    // A demo coached with no assessment assigned has no criteria to compare.
    .where(and(eq(demos.userId, demo.userId), eq(demos.teamId, demo.teamId), sql`jsonb_array_length(${demoAssessments.rubrics}) > 0`))
    .orderBy(desc(sql`coalesce(${demos.scheduledStart}, ${demos.runStartedAt}, ${demoAssessments.runAt})`), desc(demos.id))
    .limit(COACHING_PATTERN_DEMOS)
  const coached = rows.reverse().map((r) => ({
    criteria: ((Array.isArray(r.rubrics) ? r.rubrics : []) as DemoRubricResult[]).flatMap((rubric) => {
      const list: DemoCriterionResult[] = rubric.criteria
      return skillCriteria(list).map((c, i) => ({ ...c, coaching: list[i]!.coaching }))
    }),
  }))
  const found = findCoachingPatterns(coached, seesLevels)
  return {
    visible: true,
    seesLevels,
    ...found,
    content: await skillContentFor(found.themes),
    canOpenPlaybooks: await hasPlaybooksAccess(callerId),
  }
}
