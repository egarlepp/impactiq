import { and, eq, exists, gte, inArray, lte, ne, sql, type SQL } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, activityAiAssessmentScores, activityProducts, demoAssessments, demoProducts, demos } from '../../../../drizzle/schema.js'
import type { AiAssessmentCriterionResult } from '../../../shared/aiAssessments.js'
import type { DemoRubricResult } from '../../../shared/demoAssessment.js'
import type { SkillCriterion, SkillScore } from '../../../shared/skillGaps.js'
import { isDemosEnabled } from '../demos/settings.js'

// Every AI Assessment score of a set of teams in a window, from calls and
// from coached demos, in one shape (src/shared/skillGaps.ts). The caller has
// already narrowed the teams to those whose scores the reader may see
// (services/aiAssessments/access.ts).

export type SkillDateBasis = 'activity' | 'created' | 'close'

export interface SkillScoreQuery {
  teamIds: string[]
  /** Nobody reads scores on their own work. */
  readerId: string
  from: Date
  to: Date
  basis?: SkillDateBasis
  memberIds?: string[]
  productIds?: string[]
}

export function skillCriteria(criteria: unknown): SkillCriterion[] {
  if (!Array.isArray(criteria)) return []
  return (criteria as (Pick<AiAssessmentCriterionResult, 'criterionId' | 'name' | 'weight' | 'level' | 'rationale'> & { coaching?: string | null })[]).map((c) => ({
    key: c.criterionId ?? `name:${c.name}`,
    name: c.name,
    weight: c.weight,
    level: typeof c.level === 'number' ? c.level : null,
    coaching: c.coaching ?? null,
    rationale: c.rationale ?? null,
  }))
}

const day = (d: Date): string => d.toISOString().slice(0, 10)

export async function loadSkillScores(q: SkillScoreQuery): Promise<SkillScore[]> {
  if (q.teamIds.length === 0) return []
  const basis = q.basis ?? 'activity'
  const members = q.memberIds ?? []
  const productIds = q.productIds ?? []

  const callAt = basis === 'created' ? activities.createdAt : activities.startDatetime
  const callWindow: SQL[] = basis === 'close'
    ? [gte(activities.crmOppCloseDate, day(q.from)), lte(activities.crmOppCloseDate, day(q.to))]
    : [gte(callAt, q.from), lte(callAt, q.to)]
  const calls = await db.select({
    activityId: activities.id, ownerId: activities.userId, at: callAt, closeDate: activities.crmOppCloseDate,
    assessmentId: activityAiAssessmentScores.assessmentId, assessmentName: activityAiAssessmentScores.assessmentName,
    criteria: activityAiAssessmentScores.criteria,
  })
    .from(activityAiAssessmentScores)
    .innerJoin(activities, eq(activities.id, activityAiAssessmentScores.activityId))
    .where(and(
      inArray(activities.teamId, q.teamIds),
      eq(activities.status, 'submitted'),
      eq(activities.isArchived, false),
      ne(activities.userId, q.readerId),
      ...callWindow,
      ...(members.length > 0 ? [inArray(activities.userId, members)] : []),
      ...(productIds.length > 0 ? [exists(db.select({ one: sql`1` }).from(activityProducts)
        .where(and(eq(activityProducts.activityId, activities.id), inArray(activityProducts.productId, productIds))))] : []),
    ))
  const when = (at: Date, close: string | null): number => (basis === 'close' && close ? new Date(close).getTime() : at.getTime())
  const out: SkillScore[] = calls.map((c) => ({
    source: 'call', sourceId: c.activityId, at: when(c.at, c.closeDate), ownerId: c.ownerId,
    assessmentName: c.assessmentName, criteria: skillCriteria(c.criteria),
  }))
  if (!(await isDemosEnabled())) return out

  // A demo counts on the day it was held: scheduled, else run, else coached.
  const demoAt = basis === 'created'
    ? sql<Date>`${demos.createdAt}`
    : sql<Date>`coalesce(${demos.scheduledStart}, ${demos.runStartedAt}, ${demoAssessments.runAt})`
  // A demo planned from an activity takes that activity's record, as everywhere else.
  const demoClose = sql<string | null>`coalesce(${activities.crmOppCloseDate}, ${demos.crmCloseDate})`
  const demoWindow: SQL[] = basis === 'close'
    ? [sql`${demoClose} >= ${day(q.from)}::date`, sql`${demoClose} <= ${day(q.to)}::date`]
    : [sql`${demoAt} >= ${q.from.toISOString()}::timestamptz`, sql`${demoAt} <= ${q.to.toISOString()}::timestamptz`]
  const coached = await db.select({
    demoId: demos.id, activityId: demos.activityId, ownerId: demos.userId, at: sql<string>`${demoAt}`, closeDate: sql<string | null>`${demoClose}`,
    rubrics: demoAssessments.rubrics,
  })
    .from(demoAssessments)
    .innerJoin(demos, eq(demos.id, demoAssessments.demoId))
    .leftJoin(activities, eq(activities.id, demos.activityId))
    .where(and(
      inArray(demos.teamId, q.teamIds),
      ne(demos.userId, q.readerId),
      ...demoWindow,
      ...(members.length > 0 ? [inArray(demos.userId, members)] : []),
      ...(productIds.length > 0 ? [exists(db.select({ one: sql`1` }).from(demoProducts)
        .where(and(eq(demoProducts.demoId, demos.id), inArray(demoProducts.productId, productIds))))] : []),
    ))
  // The same meeting can be scored twice: on its activity and on its demo. The activity's score is the one counted.
  const assessmentKey = (id: string | null, name: string): string => id ?? `name:${name}`
  const scoredCalls = new Set(calls.map((c) => `${c.activityId}|${assessmentKey(c.assessmentId, c.assessmentName)}`))
  for (const d of coached) {
    const rubrics = (Array.isArray(d.rubrics) ? d.rubrics : []) as DemoRubricResult[]
    for (const r of rubrics) {
      if (d.activityId && scoredCalls.has(`${d.activityId}|${assessmentKey(r.assessmentId, r.name)}`)) continue
      out.push({
        source: 'demo', sourceId: d.demoId, at: when(new Date(d.at), d.closeDate), ownerId: d.ownerId,
        assessmentName: r.name, criteria: skillCriteria(r.criteria),
      })
    }
  }
  return out
}
