import { AI_ASSESSMENT_MAX_LEVEL } from '../../../shared/aiAssessments.js'
import { findSkillSlip } from '../../../shared/skillGaps.js'
import { assessmentScoreTeamIds } from '../aiAssessments/access.js'
import { resolveWhatChanged } from '../config/whatChangedSettings.js'
import { loadSkillScores } from '../skills/scores.js'
import { comparisonWindow, SEVERITY_RANK, type Anomaly, type AnomalyResult } from './anomalies.js'

// The skill_slipped check of What Changed (v1.622.0). It reads assessment
// scores, which not every reader of the panel may see, so it is not one of
// detectAnomalies()'s detectors: the dashboard route adds it per reader, and
// the event webhook and the AI summary, which are the same for everyone,
// never carry it.

async function slipFinding(readerId: string, scope: { teamIds: string[]; productIds: string[]; weekShift: number }): Promise<Anomaly | null> {
  const { settings: cfg } = await resolveWhatChanged(scope.teamIds)
  if (!cfg.checks.skill_slipped) return null
  const teamIds = await assessmentScoreTeamIds(readerId, scope.teamIds)
  if (teamIds.length === 0) return null
  const w = comparisonWindow(scope.weekShift, cfg.baselineWeeks)
  const scores = await loadSkillScores({ teamIds, readerId, from: w.baseStart, to: w.weekEnd, productIds: scope.productIds })
  const start = w.weekStart.getTime()
  const slip = findSkillSlip(
    scores.filter((s) => s.at >= start), scores.filter((s) => s.at < start),
    { minScored: cfg.skillMinScored, minDrop: cfg.skillMinDrop },
  )
  if (!slip) return null
  const drop = slip.usual - slip.level
  return {
    code: 'skill_slipped',
    severity: drop >= cfg.skillMinDrop * 2 ? 'medium' : 'low',
    subjectType: 'skill',
    subjectId: null,
    subjectName: slip.name,
    params: { name: slip.name, level: slip.level, usual: slip.usual, count: slip.scored, max: AI_ASSESSMENT_MAX_LEVEL },
    magnitude: drop,
  }
}

/**
 * The week's findings plus the skill one, for a reader who may see scores. It
 * goes after the others of its severity and never pushes one out: with the
 * list full it is counted as not shown, so everyone reads the same findings
 * and the saved summary still fits them.
 */
export async function withSkillSlip(
  result: AnomalyResult, readerId: string, scope: { teamIds: string[]; productIds: string[]; weekShift: number },
): Promise<AnomalyResult> {
  const finding = await slipFinding(readerId, scope).catch(() => null)
  if (!finding) return result
  if (result.anomalies.length >= result.settings.maxFindings) return { ...result, suppressed: result.suppressed + 1 }
  const after = result.anomalies.findIndex((a) => SEVERITY_RANK[a.severity] > SEVERITY_RANK[finding.severity])
  const at = after === -1 ? result.anomalies.length : after
  return { ...result, anomalies: [...result.anomalies.slice(0, at), finding, ...result.anomalies.slice(at)] }
}
