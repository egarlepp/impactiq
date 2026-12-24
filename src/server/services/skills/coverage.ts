import { subWeeks } from 'date-fns'
import { getAccessibleTeamIds } from '../../middleware/rbac.js'
import {
  HIDDEN_SKILL_COVERAGE, SKILL_COVERAGE_PAGE_KEY, SKILL_COVERAGE_WEEKS, skillCoverageRows, weakSkills, type SkillCoverage,
} from '../../../shared/skillGaps.js'
import { assessmentScoreTeamIds } from '../aiAssessments/access.js'
import { hasPageGrant } from '../auth/pageGrant.js'
import { skillContentFor } from './content.js'
import { loadSkillScores } from './scores.js'

/**
 * Skill Coverage (v1.622.0): the weak skills of the teams whose scores the
 * reader may see, against the approved Playbooks content that speaks to each.
 * Playbooks is one library for every team, so the teams are read together.
 * Hidden, not refused, for someone without score access: the rest of the
 * Products page is still theirs. No name, no call, no demo; no AI call.
 */
export async function loadSkillCoverage(readerId: string): Promise<SkillCoverage> {
  if (!(await hasPageGrant(readerId, SKILL_COVERAGE_PAGE_KEY))) return HIDDEN_SKILL_COVERAGE
  const teamIds = await assessmentScoreTeamIds(readerId, await getAccessibleTeamIds(readerId))
  if (teamIds.length === 0) return HIDDEN_SKILL_COVERAGE
  const now = new Date()
  const { enough, weak } = weakSkills(await loadSkillScores({ teamIds, readerId, from: subWeeks(now, SKILL_COVERAGE_WEEKS), to: now }))
  const content = await skillContentFor(weak)
  return content ? { visible: true, enough, rows: skillCoverageRows(weak, content) } : HIDDEN_SKILL_COVERAGE
}
