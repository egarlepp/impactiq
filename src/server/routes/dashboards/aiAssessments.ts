import { Router } from 'express'
import { z } from 'zod'
import { and, eq, inArray, ne } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, activityAiAssessmentScores, aiAssessments, users } from '../../../../drizzle/schema.js'
import { requireDashboardAccess } from '../../middleware/rbac.js'
import { assessmentScoreTeamIds } from '../../services/aiAssessments/access.js'
import { summarizeAssessmentScores } from '../../services/aiAssessments/dashboard.js'
import { hasPageGrant } from '../../services/auth/pageGrant.js'
import { hasPlaybooksAccess } from '../../services/playbooks/access.js'
import { skillContentFor } from '../../services/skills/content.js'
import { loadOneToOnePrep, prepTeamIds } from '../../services/skills/oneToOne.js'
import { loadSkillScores } from '../../services/skills/scores.js'
import { SKILL_GAPS_PAGE_KEY, summarizeSkillGaps, type TeamSkillGaps } from '../../../shared/skillGaps.js'
import {
  dateWindow,
  parseDateBasis,
  parseMemberIds,
  parseProductIds,
  parseWeekShift,
  productFilterCond,
  resolveTeamScope,
  windowFor,
} from './shared.js'

export const aiAssessmentsDashRoutes = Router()

// GET /api/dashboards/ai-assessments?teamId=&weeks=&userIds=&productIds=
// AI Assessment Scores (v1.463.0): the scores Generate and Run assessment
// wrote, for submitted activities in scope, by the activity's date. Same
// visibility as the drawer's Assessments tab: Leaders with the
// activities.ai_assessments grant, and never the caller's own activities.
aiAssessmentsDashRoutes.get('/ai-assessments', requireDashboardAccess('aiAssessments'), async (req, res) => {
  const callerId = req.user!.id
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const inScope = (await resolveTeamScope(req, teamId)) ?? []
  if (inScope.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }
  const teamIds = await assessmentScoreTeamIds(callerId, inScope)
  if (teamIds.length === 0) { res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} }); return }

  const dateBasis = parseDateBasis(req.query['dateBasis'])
  const weeksBack = Number(req.query['weeks'] ?? 12)
  const { rangeStart, rangeEnd } = windowFor(req, Number.isFinite(weeksBack) ? weeksBack : 12, parseWeekShift(req.query['weekShift']))
  const memberIds = parseMemberIds(req.query['userIds'])
  const productCond = productFilterCond(parseProductIds(req.query['productIds']))

  const rows = await db
    .select({
      activityId: activities.id,
      teamId: activities.teamId,
      title: activities.title,
      startDatetime: activities.startDatetime,
      ownerId: activities.userId,
      ownerName: users.displayName,
      assessmentId: activityAiAssessmentScores.assessmentId,
      assessmentName: activityAiAssessmentScores.assessmentName,
      assessmentVersion: activityAiAssessmentScores.assessmentVersion,
      currentVersion: aiAssessments.version,
      zeroed: activityAiAssessmentScores.zeroedScore,
      observed: activityAiAssessmentScores.observedScore,
      notObservedCount: activityAiAssessmentScores.notObservedCount,
      criteriaCount: activityAiAssessmentScores.criteriaCount,
      criteria: activityAiAssessmentScores.criteria,
      runAt: activityAiAssessmentScores.runAt,
    })
    .from(activityAiAssessmentScores)
    .innerJoin(activities, eq(activities.id, activityAiAssessmentScores.activityId))
    .innerJoin(users, eq(users.id, activities.userId))
    .leftJoin(aiAssessments, eq(aiAssessments.id, activityAiAssessmentScores.assessmentId))
    .where(and(
      inArray(activities.teamId, teamIds),
      eq(activities.status, 'submitted'), // CLAUDE.md §21: never draft on a leader dashboard
      eq(activities.isArchived, false),
      ne(activities.userId, callerId), // nobody sees scores on their own calls
      ...dateWindow(dateBasis, rangeStart, rangeEnd),
      ...(memberIds.length > 0 ? [inArray(activities.userId, memberIds)] : []),
      ...(productCond ? [productCond] : []),
    ))

  const assessments = summarizeAssessmentScores(rows.map((r) => ({ ...r, ownerName: r.ownerName ?? '—', currentVersion: r.currentVersion ?? null })))
  // 1:1 Prep opens only for people whose team the reader leads (v1.622.0).
  const prepTeams = new Set(await prepTeamIds(callerId, teamIds))
  const prepPeople = new Set(rows.filter((r) => prepTeams.has(r.teamId)).map((r) => r.ownerId))
  for (const a of assessments) for (const p of a.people) p.canPrep = prepPeople.has(p.userId)
  res.json({ data: assessments, error: null, meta: { scoredCount: rows.length } })
})

// GET /api/dashboards/one-to-one-prep?teamId=&userId=
// 1:1 Prep (v1.622.0): what to start with and what to work on with one person,
// from their newest scored calls and coached demos, whatever the dashboard's
// dates. For the leaders of that person's team and App Admins, and never for
// the person themselves. No AI call.
aiAssessmentsDashRoutes.get('/one-to-one-prep', requireDashboardAccess('aiAssessments'), async (req, res) => {
  const callerId = req.user!.id
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const personId = typeof req.query['userId'] === 'string' ? req.query['userId'] : ''
  const inScope = (await resolveTeamScope(req, teamId)) ?? []
  if (inScope.length === 0 || !z.uuid().safeParse(personId).success) { res.status(400).json({ data: null, error: 'errors.validation', meta: {} }); return }
  const teamIds = personId === callerId ? [] : await prepTeamIds(callerId, inScope)
  if (teamIds.length === 0) { res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} }); return }
  const prep = await loadOneToOnePrep(callerId, personId, teamIds)
  if (!prep) { res.status(404).json({ data: null, error: 'errors.not_found', meta: {} }); return }
  res.json({ data: prep, error: null, meta: {} })
})

// GET /api/dashboards/skill-gaps?teamId=&weeks=&userIds=&productIds=
// Team Skill Gaps (v1.621.0): the criteria the team is weakest at, over scored
// calls and coached demos together. Team level only: no name, no activity and
// no demo is sent, and a criterion needs scores from several people
// (src/shared/skillGaps.ts). Same visibility as the scores above, plus its own
// Role Management row. No AI call.
aiAssessmentsDashRoutes.get('/skill-gaps', requireDashboardAccess('aiAssessments'), async (req, res) => {
  const readerId = req.user!.id
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  const inScope = (await resolveTeamScope(req, teamId)) ?? []
  if (inScope.length === 0) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }
  const teamIds = await assessmentScoreTeamIds(readerId, inScope)
  if (teamIds.length === 0 || !(await hasPageGrant(readerId, SKILL_GAPS_PAGE_KEY))) {
    res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} })
    return
  }
  const weeksBack = Number(req.query['weeks'] ?? 12)
  const { rangeStart, rangeEnd } = windowFor(req, Number.isFinite(weeksBack) ? weeksBack : 12, parseWeekShift(req.query['weekShift']))
  // The same length of time right before, for the trend.
  const before = new Date(rangeStart.getTime() - (rangeEnd.getTime() - rangeStart.getTime()))
  const scores = await loadSkillScores({
    teamIds, readerId, from: before, to: rangeEnd,
    basis: parseDateBasis(req.query['dateBasis']),
    memberIds: parseMemberIds(req.query['userIds']),
    productIds: parseProductIds(req.query['productIds']),
  })
  const from = rangeStart.getTime()
  const summary = summarizeSkillGaps(scores.filter((s) => s.at >= from), scores.filter((s) => s.at < from))
  const data: TeamSkillGaps = {
    ...summary,
    content: await skillContentFor(summary.gaps),
    canOpenPlaybooks: await hasPlaybooksAccess(readerId),
  }
  res.json({ data, error: null, meta: {} })
})
