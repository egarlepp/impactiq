import { and, desc, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, type demos } from '../../../../drizzle/schema.js'
import { getAccessibleTeamIds } from '../../middleware/rbac.js'
import { getEvaluationSourceSetting } from '../criteriaiq/evaluationSource.js'
import { getCriteriaIqConfig } from '../criteriaiq/config.js'
import { isCriteriaIqProjectLink, projectsEnabled } from '../../../shared/evaluationSource.js'
import { DEMO_PROJECTS_MAX, EMPTY_DEMO_PROJECTS, groupDemoProjects, type DemoProjects } from '../../../shared/demoProjects.js'
import { isUuid } from '../../../shared/uuid.js'

type DemoRow = typeof demos.$inferSelect

/**
 * The Projects for a demo's Opportunity and for the rest of its Account
 * (src/shared/demoProjects.ts). Read from ImpactIQ's own activities only: no
 * CRM or CriteriaIQ call. The Opportunity and Account are the ones on the
 * activity the demo was planned from, and that activity is read under the
 * usual rule (submitted, or the caller's own); so are the activities that
 * link the Projects (submitted in a team the caller can see, or their own).
 */
export async function demoProjects(row: DemoRow, callerId: string): Promise<DemoProjects> {
  if (!row.activityId) return EMPTY_DEMO_PROJECTS
  if (!projectsEnabled((await getEvaluationSourceSetting()).primary)) return EMPTY_DEMO_PROJECTS
  const [own] = await db.select({
    userId: activities.userId, status: activities.status, whatId: activities.crmWhatId, whatType: activities.crmWhatType, whatName: activities.crmWhatName,
    accountId: activities.crmAccountId, accountName: activities.crmAccountName,
  }).from(activities).where(eq(activities.id, row.activityId)).limit(1)
  if (!own || (own.status !== 'submitted' && own.userId !== callerId)) return EMPTY_DEMO_PROJECTS
  // An activity linked straight to an Account has the Account as its "what".
  const accountId = own.accountId ?? (own.whatType === 'Account' ? own.whatId : null)
  const accountName = own.accountName ?? (own.whatType === 'Account' ? own.whatName : null)
  const opportunityId = own.whatType === 'Opportunity' ? own.whatId : null
  const scope = {
    opportunity: opportunityId ? { name: own.whatName ?? '' } : null,
    account: accountId ? { name: accountName ?? '' } : null,
  }
  const matches = [
    ...(opportunityId ? [eq(activities.crmWhatId, opportunityId)] : []),
    ...(accountId ? [eq(activities.crmAccountId, accountId), eq(activities.crmWhatId, accountId)] : []),
  ]
  if (matches.length === 0) return { ...EMPTY_DEMO_PROJECTS, ...scope }
  const teams = await getAccessibleTeamIds(callerId)
  const found = await db.select({
    relatedType: activities.crmRelatedType, relatedId: activities.crmRelatedId, relatedName: activities.crmRelatedName,
    status: activities.crmEvalStatus, stage: activities.crmEvalStage, type: activities.crmEvalType,
    startDate: activities.crmEvalStartDate, endDate: activities.crmEvalEndDate, primaryEngineer: activities.crmEvalPrimaryEngineer,
    deleted: activities.crmRelatedDeleted,
    whatId: activities.crmWhatId, whatType: activities.crmWhatType, whatName: activities.crmWhatName,
    effortHours: activities.effortHours, start: activities.startDatetime,
  }).from(activities)
    .where(and(
      or(...matches),
      isNotNull(activities.crmRelatedId),
      eq(activities.isArchived, false),
      or(eq(activities.userId, callerId), teams.length > 0 ? and(eq(activities.status, 'submitted'), inArray(activities.teamId, teams)) : undefined),
    ))
    .orderBy(desc(activities.startDatetime))
    .limit(DEMO_PROJECTS_MAX)
  if (found.length === 0) return { ...EMPTY_DEMO_PROJECTS, ...scope }
  const baseUrl = found.some((f) => isCriteriaIqProjectLink(f.relatedType)) ? (await getCriteriaIqConfig())?.baseUrl ?? null : null
  const lists = groupDemoProjects(
    found.map((f) => {
      const onOpp = f.whatType === 'Opportunity' && !!f.whatId
      return {
        relatedType: f.relatedType, relatedId: f.relatedId!, relatedName: f.relatedName,
        status: f.status, stage: f.stage, type: f.type, startDate: f.startDate, endDate: f.endDate, primaryEngineer: f.primaryEngineer,
        deleted: f.deleted,
        onOpportunity: onOpp && f.whatId === opportunityId,
        opportunityName: onOpp ? f.whatName : null,
        effortHours: Number(f.effortHours), start: f.start.toISOString(),
      }
    }),
    isCriteriaIqProjectLink,
    (id) => (baseUrl && isUuid(id) ? `${baseUrl}/project/${id}` : null),
  )
  return { ...scope, ...lists }
}
