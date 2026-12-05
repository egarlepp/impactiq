import { asc, eq } from 'drizzle-orm'
import { cleanCustomOutcomes } from '../../../shared/demoContent.js'
import { db } from '../../db/index.js'
import { activities, demoAssessments, demoProducts, demos, products, users } from '../../../../drizzle/schema.js'
import {
  DEMO_TRANSCRIPT_MAX_CHARS,
  DEMO_TRANSCRIPT_MIN_CHARS,
  EMPTY_DEMO_ANALYSIS,
  HIDDEN_DEMO_ASSESSMENT,
  cleanTranscriptText,
  presentDemoRubrics,
  type DemoAnalysis,
  type DemoAssessmentBlockedReason,
  type DemoAssessmentSource,
  type DemoAssessmentView,
  type DemoRubricResult,
} from '../../../shared/demoAssessment.js'
import { aiAvailability, runAi, type AiResult } from '../ai/gateway.js'
import type { AiFeature } from '../../../shared/ai.js'
import { getAiNotesTeam, linkedCallIds, loadTranscriptCalls, teamOverLimit, type AiNotesTeam, type AskAi } from '../aiNotes/generate.js'
import { transcriptText } from '../aiNotes/prompt.js'
import { leadsAssessmentTeam } from '../aiAssessments/access.js'
import type { PromptRubric } from '../aiAssessments/prompt.js'
import { assessmentsForActivity, assessmentsForDemoTypes, loadScoringActivity } from '../aiAssessments/score.js'
import { gongReadinessForTeam } from '../gong/demo.js'
import {
  DEMO_ASSESSMENT_JSON_SCHEMA,
  DEMO_ASSESSMENT_SYSTEM_PROMPT,
  DEMO_CHUNK_SYSTEM_PROMPT,
  DEMO_SINGLE_PASS_MAX_CHARS,
  chunkPlainText,
  demoAssessmentUserPrompt,
  parseDemoAssessmentAnswer,
  type DemoPromptPlan,
} from './assessmentPrompt.js'

// The demo AI assessment (v1.497.0, docs/demos.md): coaching for the
// presenter and scores for their leaders, from one read of the demo's
// transcript. It runs only when the presenter clicks Run, through runAi()
// (provider routing, the app-wide budget and the usage log apply) and under
// the team's AI switch and monthly limit. The transcript is not stored.
//
// Who reads it:
// - the presenter: the coaching, never a level or a score;
// - a leader of the demo's team with Role Management's AI Assessments grant,
//   or an App Admin, when it is not their own demo: everything, plus their
//   own overall score;
// - a teammate who can open the demo: nothing.

export type AssessedDemo = Pick<typeof demos.$inferSelect, 'id' | 'userId' | 'teamId' | 'activityId' | 'title' | 'painLabel' | 'roles' | 'customOutcomes' | 'expectedOutcomes' | 'expectedOutcomeOther'>

/** The AI Assessments that run on a demo: its activity's, else those on the team's demo types. */
export async function rubricsForDemo(demo: Pick<AssessedDemo, 'teamId' | 'activityId'>): Promise<PromptRubric[]> {
  if (demo.activityId) {
    const scoring = await loadScoringActivity(demo.activityId)
    if (scoring) return assessmentsForActivity(scoring)
  }
  return assessmentsForDemoTypes(demo.teamId)
}

async function seesDemoScores(callerId: string, demo: Pick<AssessedDemo, 'userId' | 'teamId'>): Promise<boolean> {
  if (demo.userId === callerId) return false
  return leadsAssessmentTeam(callerId, demo.teamId)
}

// Why the presenter can't run it right now, or null. No Gong or AI call.
export async function runBlockedReason(isOwner: boolean, team: AiNotesTeam | null, feature: AiFeature = 'demo_assessment'): Promise<DemoAssessmentBlockedReason | null> {
  if (!isOwner) return 'not_owner'
  if (team?.isDemo) return 'demo_data'
  if (!team?.enabled) return 'team_off'
  const availability = await aiAvailability(feature)
  if (!availability.ok) return availability.reason === 'over_budget' ? 'over_budget' : 'unavailable'
  if (await teamOverLimit(team)) return 'team_over_budget'
  return null
}

// Linked call recordings the presenter can pull from: the demo's own
// activity only, and only while it is still theirs.
export async function pullableActivityId(demo: Pick<AssessedDemo, 'userId' | 'teamId' | 'activityId'>): Promise<string | null> {
  if (!demo.activityId) return null
  const [act] = await db.select({ userId: activities.userId }).from(activities).where(eq(activities.id, demo.activityId)).limit(1)
  if (!act || act.userId !== demo.userId) return null
  return (await gongReadinessForTeam(demo.teamId)).ready ? demo.activityId : null
}

/** The Coaching tab for this caller. The route has already checked the caller may open the demo. */
export async function buildDemoAssessmentView(callerId: string, demo: AssessedDemo): Promise<DemoAssessmentView> {
  const isOwner = demo.userId === callerId
  const seesScores = await seesDemoScores(callerId, demo)
  if (!isOwner && !seesScores) return HIDDEN_DEMO_ASSESSMENT
  const team = await getAiNotesTeam(demo.teamId)
  const blockedReason = await runBlockedReason(isOwner, team)
  const rubrics = await rubricsForDemo(demo)
  const callActivityId = isOwner ? await pullableActivityId(demo) : null
  const callCount = callActivityId ? (await linkedCallIds(callActivityId)).length : 0
  const [row] = await db.select().from(demoAssessments).where(eq(demoAssessments.demoId, demo.id)).limit(1)
  const names = new Map<string, string>()
  const nameIds = [row?.runBy, seesScores ? row?.leaderScoredBy : null].filter((id): id is string => !!id)
  for (const id of new Set(nameIds)) {
    const [u] = await db.select({ name: users.displayName }).from(users).where(eq(users.id, id)).limit(1)
    if (u) names.set(id, u.name)
  }
  return {
    visible: true,
    isOwner,
    seesScores,
    canRun: blockedReason === null,
    blockedReason,
    assigned: rubrics.map((r) => ({ assessmentId: r.id, name: r.name })),
    callCount,
    result: row ? {
      runAt: row.runAt.toISOString(),
      runByName: row.runBy ? names.get(row.runBy) ?? null : null,
      source: row.source,
      sourceName: row.sourceName,
      truncated: row.truncated,
      analysis: { ...EMPTY_DEMO_ANALYSIS, ...(row.analysis as Partial<DemoAnalysis>) },
      rubrics: presentDemoRubrics((Array.isArray(row.rubrics) ? row.rubrics : []) as DemoRubricResult[], seesScores),
    } : null,
    leader: seesScores && row ? {
      score: row.leaderScore,
      note: row.leaderNote,
      byName: row.leaderScoredBy ? names.get(row.leaderScoredBy) ?? null : null,
      at: row.leaderScoredAt ? row.leaderScoredAt.toISOString() : null,
    } : null,
  }
}

export type DemoAssessmentRunInput =
  | { source: 'upload'; transcript: string; fileName: string | null }
  | { source: 'calls' }

export type DemoAssessmentResult =
  | { ok: true }
  | { ok: false; status: number; error: string }

export const BLOCKED_ERROR: Record<DemoAssessmentBlockedReason, { status: number; error: string }> = {
  not_owner: { status: 403, error: 'errors.forbidden' },
  demo_data: { status: 409, error: 'errors.demo_assessment.demo_data' },
  team_off: { status: 409, error: 'errors.demo_assessment.team_off' },
  unavailable: { status: 503, error: 'errors.demo_assessment.unavailable' },
  over_budget: { status: 503, error: 'errors.demo_assessment.over_budget' },
  team_over_budget: { status: 409, error: 'errors.demo_assessment.team_over_budget' },
}

export function aiError(result: Extract<AiResult, { ok: false }>): { status: number; error: string } {
  if (result.reason === 'error' && result.message === 'team_over_budget') return BLOCKED_ERROR.team_over_budget
  if (result.reason === 'over_budget') return BLOCKED_ERROR.over_budget
  if (result.reason === 'disabled' || result.reason === 'no_provider') return BLOCKED_ERROR.unavailable
  return { status: 502, error: 'errors.demo_assessment.failed' }
}

async function promptPlan(demo: AssessedDemo): Promise<DemoPromptPlan> {
  const names = await db.select({ name: products.name }).from(demoProducts)
    .innerJoin(products, eq(products.id, demoProducts.productId))
    .where(eq(demoProducts.demoId, demo.id))
    .orderBy(asc(demoProducts.position))
  return {
    title: demo.title,
    products: names.map((n) => n.name),
    pain: demo.painLabel,
    roles: demo.roles,
    expectedOutcomes: [...demo.expectedOutcomes.map((k) => k.replace(/_/g, ' ')), ...(demo.expectedOutcomeOther.trim() ? [demo.expectedOutcomeOther.trim()] : []), ...cleanCustomOutcomes(demo.customOutcomes).map((o) => o.label)],
  }
}

/**
 * Run (or rerun) the assessment. Owner only. A rerun replaces the coaching
 * and the rubric results; the leader's own overall score stays.
 * Thrown Gong errors (GongError) are left to the caller, which answers 502.
 */
export async function runDemoAssessment(callerId: string, demo: AssessedDemo, input: DemoAssessmentRunInput): Promise<DemoAssessmentResult> {
  const team = await getAiNotesTeam(demo.teamId)
  const blocked = await runBlockedReason(demo.userId === callerId, team)
  if (blocked) return { ok: false, ...BLOCKED_ERROR[blocked] }
  if (!team) return { ok: false, status: 404, error: 'errors.not_found' }

  let text: string
  let source: DemoAssessmentSource
  let sourceName: string | null = null
  if (input.source === 'upload') {
    text = cleanTranscriptText(input.transcript)
    source = 'upload'
    sourceName = input.fileName
  } else {
    const activityId = await pullableActivityId(demo)
    const calls = activityId ? await loadTranscriptCalls(activityId) : []
    if (calls.length === 0) return { ok: false, status: 409, error: 'errors.demo_assessment.no_transcript' }
    text = transcriptText(calls)
    source = 'calls'
  }
  if (text.length < DEMO_TRANSCRIPT_MIN_CHARS) return { ok: false, status: 400, error: 'errors.demo_assessment.too_short' }
  let truncated = false
  if (text.length > DEMO_TRANSCRIPT_MAX_CHARS) {
    // Only linked calls can be this long (an upload is refused by the route).
    text = text.slice(0, DEMO_TRANSCRIPT_MAX_CHARS)
    truncated = true
  }
  const sourceChars = text.length

  const ask: AskAi = async (req) => {
    if (await teamOverLimit(team)) return { ok: false, reason: 'error', message: 'team_over_budget' }
    return runAi(req)
  }

  // A long demo is condensed in parts first; the coaching is written from those.
  let sourceText = text
  let sourceIsSummary = false
  if (text.length > DEMO_SINGLE_PASS_MAX_CHARS) {
    const split = chunkPlainText(text)
    truncated = truncated || split.truncated
    const parts: string[] = []
    for (const chunk of split.chunks) {
      const r = await ask({ feature: 'demo_assessment', system: DEMO_CHUNK_SYSTEM_PROMPT, user: chunk, effort: 'low', maxTokens: 4000, requestedBy: callerId, teamId: team.id })
      if (!r.ok) return { ok: false, ...aiError(r) }
      parts.push(r.text.trim())
    }
    sourceText = parts.join('\n')
    sourceIsSummary = true
  }

  const rubrics = await rubricsForDemo(demo)
  const result = await ask({
    feature: 'demo_assessment',
    system: DEMO_ASSESSMENT_SYSTEM_PROMPT,
    user: demoAssessmentUserPrompt({ plan: await promptPlan(demo), rubrics, sourceText, sourceIsSummary }),
    maxTokens: 10_000,
    requestedBy: callerId,
    teamId: team.id,
    json: { name: 'demo_assessment', schema: DEMO_ASSESSMENT_JSON_SCHEMA },
  })
  if (!result.ok) return { ok: false, ...aiError(result) }
  const parsed = parseDemoAssessmentAnswer(result.text, rubrics)
  if (!parsed) return { ok: false, status: 502, error: 'errors.demo_assessment.failed' }

  const values = {
    teamId: demo.teamId,
    source,
    sourceName,
    sourceChars,
    truncated,
    analysis: parsed.analysis,
    rubrics: parsed.rubrics,
    providerId: result.providerId,
    model: result.model,
    runBy: callerId,
    runAt: new Date(),
  }
  await db.insert(demoAssessments).values({ demoId: demo.id, ...values })
    .onConflictDoUpdate({ target: demoAssessments.demoId, set: values })
  return { ok: true }
}

/** A leader's own overall score and note. Refused until the assessment has run. */
export async function setDemoLeaderScore(callerId: string, demo: AssessedDemo, input: { score?: number | null | undefined; note?: string | undefined }): Promise<DemoAssessmentResult> {
  if (!(await seesDemoScores(callerId, demo))) return { ok: false, status: 403, error: 'errors.forbidden' }
  const [row] = await db.select({ demoId: demoAssessments.demoId }).from(demoAssessments).where(eq(demoAssessments.demoId, demo.id)).limit(1)
  if (!row) return { ok: false, status: 409, error: 'errors.demo_assessment.not_run' }
  await db.update(demoAssessments).set({
    ...(input.score !== undefined ? { leaderScore: input.score } : {}),
    ...(input.note !== undefined ? { leaderNote: input.note } : {}),
    leaderScoredBy: callerId,
    leaderScoredAt: new Date(),
  }).where(eq(demoAssessments.demoId, demo.id))
  return { ok: true }
}
