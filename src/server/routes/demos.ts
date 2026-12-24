import { createHash } from 'node:crypto'
import { Router, type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { activities, activityNotes, activityProducts, demoCompetitorCards, demoDiscoveryQuestions, demoNotes, demoObjections, demoOutcomeProducts, demoOutcomes, demoPainProducts, demoPains, demoProducts, demoRoles, demoSteps, demos, outlookEvents, productTeams, products, teamActivityTypes, users } from '../../../drizzle/schema.js'
import { getAccessibleTeamIds } from '../middleware/rbac.js'
import { requireDemosEnabled } from '../middleware/demos.js'
import { canSeeDemo, demosAccess, leadsAnyTeam, readableDemoTeams, seesTeamDemos, type DemosAccess } from '../services/demos/access.js'
import { definedEntries } from '../lib/records.js'
import { buildDemoPlan, MAX_DEMO_PRODUCTS, MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from '../../shared/demoPlan.js'
import { cleanCustomOutcomes, DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX, type DemoCompetitorCard, type DemoDiscoveryQuestion, type DemoObjection, type DemoOutcome, type DemoPain, type DemoRole, personasForLabels } from '../../shared/demoContent.js'
import { shapeDemoRole } from '../services/demos/personas.js'
import { planUseCases, scriptUseCasesFor, stepsOfferedFor } from '../services/playbooks/useCases.js'
import { asksForDiscovery } from '../services/playbooks/questionLinks.js'
import { cleanDemoScript, DEMO_SCRIPT_MAX, DEMO_SCRIPT_SKIPS_MAX, scriptedUseCaseIds } from '../../shared/demoScript.js'
import { customOutcomesFor } from '../services/demos/customOutcomes.js'
import { isDemoCrmConnected } from '../services/demos/crmConnected.js'
import type { DemoStep } from '../../shared/demoSteps.js'
import {
  cleanDemoRoles, cleanExpectedOutcomes, demoHasDeal, DEMO_ATTACHED_NOTES_MAX, DEMO_LIST_MAX, DEMO_NOTE_CHOICES_MAX, DEMO_NOTE_SNIPPET_MAX, DEMO_NOTES_MAX, DEMO_OUTCOME_OTHER_MAX, DEMO_ROLES_PER_DEMO_MAX,
  DEMO_ACTIVITY_CANDIDATES_MAX, DEMO_HISTORY_MAX, DEMO_TITLE_MAX, EXPECTED_OUTCOME_KEYS,
  type DemoActivityCandidate, type DemoActivityLink, type DemoActivityRef, type DemoDetail, type DemoHistory, type DemoHistoryGroup, type DemoNoteRef, type DemoPipeline, type DemoPlanningOptions, type DemoProductRef, type DemoProjectRef, type DemoSummary,
} from '../../shared/demoRecord.js'
import {
  cleanFollowUps, cleanReviewPick, DEMO_DISPOSITIONS, DEMO_FOLLOW_UP_TEXT_MAX, DEMO_FOLLOW_UPS_MAX, DEMO_OUTCOME_SUMMARY_MAX,
  dispositionNeedsAssessment, isDemoDisposition, type DemoDisposition, type DemoReviewPick, type DemoReviewPickKind,
} from '../../shared/demoReview.js'
import { REVIEW_CHOICE_LABEL_MAX } from '../../shared/demoReviewChoices.js'
import { followUpChoicesById, resolveReviewPick, reviewChoicesForDemo, type PickInput } from '../services/demos/reviewChoices.js'
import { DEMO_LABEL_MAX } from '../../shared/demoContent.js'
import { cleanAutoEndReason } from '../../shared/demoRun.js'
import {
  cleanCustomerPeople, cleanInternalPeople, DEMO_CUSTOMER_PEOPLE_MAX, DEMO_INTERNAL_PEOPLE_MAX, DEMO_PERSON_NAME_MAX, DEMO_PERSON_ROLE_MAX,
} from '../../shared/demoPeople.js'
import {
  cleanDiscoveryAdded, cleanDiscoveryAnswers, DEMO_DISCOVERY_ADDED_MAX, discoveryTextSnapshot, DEMO_CRM_ID_MAX, DEMO_CRM_TEXT_MAX, DEMO_CRM_TYPES, DEMO_DISCOVERY_ANSWER_MAX, DEMO_DISCOVERY_ANSWERS_MAX,
  demoCompanyName, isDemoCrmType, isInternalEmail, readAttendees, withAddedAttendees, type DemoActivityDetails, type DemoCrmLink, type DemoCrmSnapshot,
} from '../../shared/demoPlanPage.js'
import { cleanPartnerPeople, cleanPresenters, DEMO_PARTNER_PEOPLE_MAX, DEMO_PERSON_EMAIL_MAX, DEMO_PRESENTERS_MAX } from '../../shared/demoPeople.js'
import { getOutlookSyncSettings } from '../services/config/integrations.js'
import { demoTemplatesRouter, readableDemoTemplate } from './demoTemplates.js'
import { demoLibraryRouter } from './demoLibrary.js'
import { demoRunRouter } from './demoRun.js'
import { demoWrapupRouter } from './demoWrapup.js'
import { demoTranscriptRouter } from './demoTranscript.js'
import { demoBriefRouter } from './demoBrief.js'
import { demoProjectsRouter } from './demoProjects.js'
import { demoContentAddRouter } from './demoContentAdd.js'
import { refuseAccessLinkWrites } from '../middleware/playbooks.js'
import { stampShaped } from '../services/playbooks/approval.js'
import {
  activitiesOnMeetings, demoCalendarMeta, demosOnMeetings, findDemoMeeting, listDemoMeetings, meetingChoice, removeDemoCalendarBlock, saveDemoCalendarBlock,
} from '../services/demos/meetings.js'
import { DEMO_MEETING_ID_MAX, demoMeetingWindow, meetingMinutesBetween, type DemoCalendarResult } from '../../shared/demoMeeting.js'
import { demoSubtypeFor, demoSubtypesForTeam } from '../services/demos/subtypes.js'
import { rateLimit } from '../middleware/rate-limit.js'
import { emitDemoEvent } from '../services/webhooks/events.js'
import { GongError } from '../services/gong/client.js'
import { getStageOutcomeMap } from '../services/crm/stageOutcomes.js'
import { isExcludedOutcome, stageOutcomeOf, type StageOutcomeMap } from '../../shared/stageOutcomes.js'
import { buildDemoAssessmentView, runDemoAssessment, setDemoLeaderScore } from '../services/demos/assessment.js'
import { buildCoachingPatterns } from '../services/demos/coachingPatterns.js'
import {
  DEMO_LEADER_NOTE_MAX, DEMO_LEADER_SCORES,
} from '../../shared/demoAssessment.js'

// The Demos page (docs/demos.md, phase 3): plan a demo and open its run sheet.
// Every route is refused while Demos is off and needs Role Management's
// "demos" page key. A demo is read by its owner, their teammates and their
// leaders (services/demos/access.ts) and changed only by its owner.
export const demosRouter = Router()

type DemosRequest = Request & { demosAccess?: DemosAccess }

async function requireDemosPage(req: Request, res: Response, next: NextFunction): Promise<void> {
  const access = await demosAccess(req.user!.id)
  if (!access.hasPage) { res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} }); return }
  (req as DemosRequest).demosAccess = access
  next()
}

demosRouter.use(requireDemosEnabled, requireDemosPage)
// Demo Templates: behind the same switch and page key, and ahead of /:id.
demosRouter.use('/templates', demoTemplatesRouter)
// The Demo Library: the same switch and page key, also ahead of /:id.
demosRouter.use('/library', demoLibraryRouter)
// Adding a question or a pain from Plan a Demo (v1.536.0), also ahead of /:id.
demosRouter.use('/content', refuseAccessLinkWrites, demoContentAddRouter)
// Running a demo (phase 4): /:id/run and what is under it.
demosRouter.use('/:id/run', demoRunRouter)
demosRouter.use('/:id/wrapup', demoWrapupRouter)
demosRouter.use('/:id/transcript', demoTranscriptRouter)
demosRouter.use('/:id/brief', demoBriefRouter)
demosRouter.use('/:id/projects', demoProjectsRouter)

const accessOf = (req: Request): DemosAccess => (req as DemosRequest).demosAccess!

const uuid = z.string().uuid()
const title = z.string().trim().min(1).max(DEMO_TITLE_MAX)
const productIds = z.array(uuid).min(1).max(MAX_DEMO_PRODUCTS)
const meetingMinutes = z.number().int().min(MIN_MEETING_MINUTES).max(MAX_MEETING_MINUTES).nullable()
const scheduledStart = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v))).nullable()
const roles = z.array(z.string().max(DEMO_LABEL_MAX)).max(DEMO_ROLES_PER_DEMO_MAX)
const person = z.object({
  name: z.string().max(DEMO_PERSON_NAME_MAX),
  role: z.string().max(DEMO_PERSON_ROLE_MAX).default(''),
  email: z.string().trim().max(DEMO_PERSON_EMAIL_MAX).optional(),
})
// Quick discovery: question id → the answer picked.
const discoveryAnswers = z.record(z.string().uuid(), z.string().max(DEMO_DISCOVERY_ANSWER_MAX))
  .refine((v) => Object.keys(v).length <= DEMO_DISCOVERY_ANSWERS_MAX)
// The unapproved questions added to this demo (Plan a Demo → Add a Question).
const discoveryAdded = z.array(z.string().uuid()).max(DEMO_DISCOVERY_ADDED_MAX)
// The use cases picked for this demo, in order, with the steps left out (Plan a Demo → Deliver The Demo).
const script = z.array(z.object({ useCaseId: z.string().uuid(), skipStepIds: z.array(z.string().uuid()).max(DEMO_SCRIPT_SKIPS_MAX).default([]) })).max(DEMO_SCRIPT_MAX)
// The CRM record picked on the form, as the search gave it. Used on a demo whose activity has no record of its own.
const crmText = z.string().trim().max(DEMO_CRM_TEXT_MAX).nullable().default(null)
const crmLink = z.object({
  type: z.enum(DEMO_CRM_TYPES),
  id: z.string().trim().min(1).max(DEMO_CRM_ID_MAX),
  name: z.string().trim().min(1).max(DEMO_CRM_TEXT_MAX),
  accountName: crmText,
  accountId: z.string().trim().min(1).max(DEMO_CRM_ID_MAX).nullable().default(null),
  salesStage: crmText,
  forecastCategory: crmText,
  amount: z.number().finite().min(0).max(1e12).nullable().default(null),
  closeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  ownerName: crmText,
}).nullable()
// v1.576.0: the deal typed on the form when no CRM Opportunity is picked; empty clears it.
const dealName = z.string().trim().max(DEMO_CRM_TEXT_MAX).nullable()
const customerPeople = z.array(person).max(DEMO_CUSTOMER_PEOPLE_MAX)
const internalPeople = z.array(person).max(DEMO_INTERNAL_PEOPLE_MAX)
const partnerPeople = z.array(person).max(DEMO_PARTNER_PEOPLE_MAX)
// Who presents each product (v1.534.0); kept only for the demo's products and people still on its lists.
const presenters = z.array(z.object({
  productId: uuid,
  kind: z.enum(['owner', 'internal', 'partner']),
  name: z.string().trim().max(DEMO_PERSON_NAME_MAX).default(''),
})).max(DEMO_PRESENTERS_MAX).nullable()
const expectedOutcomes = z.array(z.enum(EXPECTED_OUTCOME_KEYS)).max(EXPECTED_OUTCOME_KEYS.length)
const expectedOutcomeOther = z.string().trim().max(DEMO_OUTCOME_OTHER_MAX)
const customOutcomeIds = z.array(z.string().uuid()).max(DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX)
const notes = z.string().max(DEMO_NOTES_MAX)
const noteIds = z.array(uuid).max(DEMO_ATTACHED_NOTES_MAX)
// An Outlook event id is opaque: only its length is checked (CLAUDE.md §7).
const outlookEventId = z.string().min(1).max(DEMO_MEETING_ID_MAX).nullable()

const createSchema = z.object({
  teamId: uuid,
  // The activity the demo is planned from (the demo button on a demo activity).
  activityId: uuid.nullable().default(null),
  title,
  productIds,
  meetingMinutes: meetingMinutes.default(null),
  scheduledStart: scheduledStart.default(null),
  painId: uuid.nullable().default(null),
  roles: roles.default([]),
  customerPeople: customerPeople.default([]),
  internalPeople: internalPeople.default([]),
  partnerPeople: partnerPeople.default([]),
  presenters: presenters.default(null),
  expectedOutcomes: expectedOutcomes.default([]),
  expectedOutcomeOther: expectedOutcomeOther.default(''),
  customOutcomeIds: customOutcomeIds.default([]),
  notes: notes.default(''),
  noteIds: noteIds.default([]),
  // The Demo Template the plan was started from, if any.
  templateId: uuid.nullable().default(null),
  // One of the Subtypes of the team's demo types.
  subtypeId: uuid.nullable().default(null),
  // One of the caller's own Outlook meetings: its time and length become the demo's.
  outlookEventId: outlookEventId.default(null),
  // With no meeting: put a block for the demo on the caller's own calendar.
  calendarBlock: z.boolean().default(false),
  discoveryAnswers: discoveryAnswers.default({}),
  discoveryAdded: discoveryAdded.default([]),
  script: script.default([]),
  crmLink: crmLink.default(null),
  dealName: dealName.default(null),
  noDeal: z.boolean().default(false),
})
const patchSchema = z.object({
  title, productIds, meetingMinutes, scheduledStart, painId: uuid.nullable(), roles, customerPeople, internalPeople, partnerPeople, presenters, expectedOutcomes, expectedOutcomeOther, customOutcomeIds, notes, noteIds, templateId: uuid.nullable(), subtypeId: uuid.nullable(),
  outlookEventId, calendarBlock: z.boolean(), discoveryAnswers, discoveryAdded, script, crmLink, dealName, noDeal: z.boolean(),
  // v1.578.0: a saved demo with no activity takes this one (the same link as PUT /:id/activity), in the same save.
  activityId: uuid,
}).partial()

// What came of the demo (the Review tab, v1.582.0 src/shared/demoReview.ts). Every field is
// optional, so ticking a follow-up sends only the follow-ups. A pick is an After The Demo item's
// id, or a name written in, or null to clear it.
const reviewPick = z.union([
  z.object({ choiceId: uuid }).strict(),
  z.object({ writeIn: z.string().trim().min(1).max(REVIEW_CHOICE_LABEL_MAX) }).strict(),
]).nullable()
const reviewSchema = z.object({
  disposition: z.enum(DEMO_DISPOSITIONS).nullable(),
  assessment: reviewPick,
  sentiment: reviewPick,
  nextStep: reviewPick,
  outcomeSummary: z.string().trim().max(DEMO_OUTCOME_SUMMARY_MAX),
  followUps: z.array(z.object({
    id: z.string().min(1).max(64),
    text: z.string().max(DEMO_FOLLOW_UP_TEXT_MAX),
    done: z.boolean(),
    due: z.string().max(10).nullable(),
    choiceId: uuid.nullable().optional(),
  })).max(DEMO_FOLLOW_UPS_MAX),
}).partial()

const invalid = { data: null, error: 'errors.demos.demo_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const forbidden = { data: null, error: 'errors.forbidden', meta: {} }
const productUnavailable = { data: null, error: 'errors.demos.product_not_available', meta: {} }
const activityUnavailable = { data: null, error: 'errors.demos.activity_not_available', meta: {} }
const noteUnavailable = { data: null, error: 'errors.demos.note_not_available', meta: {} }
const painMissing = { data: null, error: 'errors.demos.pain_not_found', meta: {} }
// v1.578.0: a demo names a company (its title) and a deal: an Opportunity, a typed deal name or No deal yet.
const dealRequired = { data: null, error: 'errors.demos.deal_required', meta: {} }
// With a CRM connected the company is a CRM record (the linked activity's, else one picked on the demo), never typed.
const companyRecordRequired = { data: null, error: 'errors.demos.company_record_required', meta: {} }

/** What a demo's company and deal lack after a save, as the answer to send; null when both are there. */
async function demoRecordProblem(d: { recordType: string | null | undefined; dealName: string | null | undefined; noDeal: boolean | null | undefined }): Promise<typeof dealRequired | null> {
  if (!d.recordType && await isDemoCrmConnected()) return companyRecordRequired
  return demoHasDeal(d) ? null : dealRequired
}
const templateUnavailable = { data: null, error: 'errors.demos.template_not_available', meta: {} }
const subtypeUnavailable = { data: null, error: 'errors.demos.subtype_not_available', meta: {} }
const meetingUnavailable = { data: null, error: 'errors.demos.meeting_not_available', meta: {} }

type DemoRow = typeof demos.$inferSelect

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

/** Published products of one team, by id. Only these can be added to a demo. */
async function plannableProductIds(teamId: string, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await db.select({ id: products.id }).from(products)
    .innerJoin(productTeams, eq(productTeams.productId, products.id))
    .where(and(eq(productTeams.teamId, teamId), eq(products.demoStatus, 'published'), inArray(products.id, [...ids])))
  return new Set(rows.map((r) => r.id))
}

async function productRefs(demoIds: readonly string[]): Promise<Map<string, DemoProductRef[]>> {
  const out = new Map<string, DemoProductRef[]>()
  if (demoIds.length === 0) return out
  const rows = await db.select({
    demoId: demoProducts.demoId, id: products.id, name: products.name, icon: products.icon, iconColor: products.iconColor,
  }).from(demoProducts)
    .innerJoin(products, eq(products.id, demoProducts.productId))
    .where(inArray(demoProducts.demoId, [...demoIds]))
    .orderBy(asc(demoProducts.position))
  for (const { demoId, ...ref } of rows) out.set(demoId, [...(out.get(demoId) ?? []), ref])
  return out
}

/**
 * The ACV of the Opportunity (or Deal) on the demo's activity, when it has
 * one. The key tells two demos on the same Opportunity apart from two
 * Opportunities without sending the CRM id: ids stay on the activity.
 */
function pipelineOf(a: {
  whatType: string | null; whatId: string | null; acv: string | null; salesStage: string | null
  isClosed: boolean | null; isWon: boolean | null; closeDate: string | null; formCloseDate: string | null
}, outcomes: StageOutcomeMap): DemoPipeline | null {
  const acv = Number(a.acv)
  if (a.whatType !== 'Opportunity' || !a.whatId || !Number.isFinite(acv) || acv <= 0) return null
  // What the deal's stage counts as (Admin → Sales Stages), else the CRM's own flags (Salesforce IsClosed/IsWon,
  // HubSpot hs_is_closed/hs_is_closed_won), kept by the snapshot refresh. Cancelled and Duplicate deals show no ACV.
  const outcome = stageOutcomeOf({ stage: a.salesStage, isClosed: a.isClosed, isWon: a.isWon }, outcomes)
  if (isExcludedOutcome(outcome)) return null
  const stage = outcome === 'won' ? 'won' : outcome === 'lost' ? 'lost' : 'open'
  return {
    acv,
    key: createHash('sha256').update(a.whatId).digest('hex').slice(0, 16),
    stage,
    closeDate: (a.closeDate ?? a.formCloseDate)?.slice(0, 10) ?? null,
  }
}

/** The demo's columns for a CRM record picked on the form; all empty when none is. */
function crmColumns(link: DemoCrmLink | null) {
  return {
    crmWhatType: link?.type ?? null,
    crmWhatId: link?.id ?? null,
    crmWhatName: link?.name ?? null,
    crmAccountName: link?.accountName ?? null,
    crmAccountId: link?.type === 'Opportunity' ? link.accountId : null,
    crmSalesStage: link?.type === 'Opportunity' ? link.salesStage : null,
    crmForecastCategory: link?.type === 'Opportunity' ? link.forecastCategory : null,
    crmAmount: link?.type === 'Opportunity' && link.amount !== null ? String(link.amount) : null,
    crmCloseDate: link?.type === 'Opportunity' ? link.closeDate : null,
    crmOwnerName: link?.ownerName ?? null,
  }
}

/**
 * The CRM record kept on the demo, read back from its columns: picked on the form for a demo with no activity, or
 * kept from a deleted activity (v1.542.0). A linked activity with its own record wins over it.
 */
function crmLinkOf(r: DemoRow): DemoCrmLink | null {
  if (!r.crmWhatId || !r.crmWhatName || !isDemoCrmType(r.crmWhatType)) return null
  const amount = r.crmAmount === null ? null : Number(r.crmAmount)
  return {
    type: r.crmWhatType, id: r.crmWhatId, name: r.crmWhatName, accountName: r.crmAccountName, accountId: r.crmAccountId,
    salesStage: r.crmSalesStage, forecastCategory: r.crmForecastCategory,
    amount: amount !== null && Number.isFinite(amount) ? amount : null,
    closeDate: r.crmCloseDate, ownerName: r.crmOwnerName,
  }
}

/** Demos as the Demos page lists them, under its read rules for the caller. Also read by the MCP server (routes/mcpDemos.ts). */
export async function summarize(rows: DemoRow[], callerId: string): Promise<DemoSummary[]> {
  if (rows.length === 0) return []
  const activityIds = rows.flatMap((r) => (r.activityId ? [r.activityId] : []))
  const [refs, owners, linked, outcomes] = await Promise.all([
    productRefs(rows.map((r) => r.id)),
    db.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, [...new Set(rows.map((r) => r.userId))])),
    activityIds.length === 0 ? [] : db.select({
      id: activities.id, userId: activities.userId, status: activities.status, effortHours: activities.effortHours,
      whatType: activities.crmWhatType, whatName: activities.crmWhatName, accountName: activities.crmAccountName,
      subtypeId: activities.subtypeId, subtypeName: activities.subtypeName,
      whatId: activities.crmWhatId, acv: activities.acv, repName: activities.crmOppOwnerName,
      isClosed: activities.crmIsClosed, isWon: activities.crmIsWon,
      closeDate: activities.crmOppCloseDate, formCloseDate: activities.oppCloseDate,
      salesStage: activities.salesStage, forecastCategory: activities.forecastCategory, oppAmount: activities.oppAmount,
    }).from(activities).where(inArray(activities.id, activityIds)),
    getStageOutcomeMap(),
  ])
  const ownerName = new Map(owners.map((o) => [o.id, o.name]))
  // A teammate reads a linked activity's hours and CRM names only once it is submitted, the same as the activity itself.
  const activity = new Map(linked.filter((a) => a.status === 'submitted' || a.userId === callerId).map((a) => [a.id, a]))
  return rows.map((r) => {
    const a = r.activityId ? activity.get(r.activityId) : undefined
    const picked = crmLinkOf(r)
    const onOpp = a?.whatType === 'Opportunity'
    const amount = a?.oppAmount ? Number(a.oppAmount) : null
    return {
    id: r.id,
    title: r.title,
    status: r.status,
    ownerId: r.userId,
    ownerName: ownerName.get(r.userId) ?? '',
    isOwner: r.userId === callerId,
    teamId: r.teamId,
    activityId: r.activityId,
    // The meeting's id goes only to the owner, whose form needs it; it is never shown.
    meeting: r.outlookEventId ? { id: r.userId === callerId && !r.outlookBlock ? r.outlookEventId : null, block: r.outlookBlock } : null,
    scheduledStart: r.scheduledStart ? r.scheduledStart.toISOString() : null,
    meetingMinutes: r.meetingMinutes,
    products: refs.get(r.id) ?? [],
    painId: r.painId,
    painLabel: r.painLabel,
    roles: r.roles,
    customerPeople: cleanCustomerPeople(r.customerPeople, r.roles),
    internalPeople: cleanInternalPeople(r.internalPeople),
    partnerPeople: cleanPartnerPeople(r.partnerPeople),
    presenters: cleanPresenters(r.presenters, (refs.get(r.id) ?? []).map((p) => p.id), { internal: cleanInternalPeople(r.internalPeople), partner: cleanPartnerPeople(r.partnerPeople) }),
    expectedOutcomes: cleanExpectedOutcomes(r.expectedOutcomes),
    expectedOutcomeOther: r.expectedOutcomeOther,
    customOutcomes: cleanCustomOutcomes(r.customOutcomes),
    notes: r.notes,
    disposition: isDemoDisposition(r.disposition) ? r.disposition : null,
    assessment: cleanReviewPick(r.reviewAssessment),
    sentiment: cleanReviewPick(r.reviewSentiment),
    nextStep: cleanReviewPick(r.reviewNextStep),
    outcomeSummary: r.outcomeSummary,
    followUps: cleanFollowUps(r.followUps),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
    templateName: r.templateName,
    // v1.502.0: the linked activity's Subtype wins over the demo's own, so the two never disagree.
    subtypeId: a?.subtypeName ? a.subtypeId : r.subtypeId,
    subtypeName: a?.subtypeName ?? r.subtypeName,
    subtypeFromActivity: !!a?.subtypeName,
    effortHours: a ? Number(a.effortHours) : null,
    crm: a && (a.whatName || a.accountName)
        ? {
          whatType: a.whatType, whatName: a.whatName, accountName: a.accountName, repName: onOpp ? a.repName : null,
          salesStage: onOpp ? a.salesStage : null, forecastCategory: onOpp ? a.forecastCategory : null,
          amount: onOpp && amount !== null && Number.isFinite(amount) ? amount : null,
          closeDate: onOpp ? (a.closeDate ?? a.formCloseDate)?.slice(0, 10) ?? null : null,
          source: 'activity' as const,
        }
      : picked
        ? {
          whatType: picked.type, whatName: picked.name, accountName: demoCompanyName(picked), repName: picked.type === 'Opportunity' ? picked.ownerName : null,
          salesStage: picked.salesStage, forecastCategory: picked.forecastCategory, amount: picked.amount, closeDate: picked.closeDate, source: 'demo' as const,
        }
        : null,
    // The record's id goes only to the owner, whose form keeps it (on a demo whose activity has no record).
    crmLink: r.userId === callerId && !a?.whatId ? picked : null,
    dealName: r.dealName,
    noDeal: r.noDeal,
    deletedActivity: !r.activityId && r.activityDeletedAt
      ? { title: r.userId === callerId ? r.deletedActivityTitle : null, start: r.deletedActivityStart ? r.deletedActivityStart.toISOString() : null, deletedAt: r.activityDeletedAt.toISOString() }
      : null,
    discoveryAnswers: cleanDiscoveryAnswers(r.discoveryAnswers),
    discoveryAdded: cleanDiscoveryAdded(r.discoveryAdded),
    script: cleanDemoScript(r.script),
    discoveryQuestions: r.discoveryQuestions ?? {},
    pipeline: a ? pipelineOf(a, outcomes) : null,
    runStartedAt: r.runStartedAt ? r.runStartedAt.toISOString() : null,
    runEndedAt: r.runEndedAt ? r.runEndedAt.toISOString() : null,
    runPausedAt: r.runPausedAt ? r.runPausedAt.toISOString() : null,
    runPausedSeconds: r.runPausedSeconds,
    runAutoEnded: r.runAutoEnded,
    runAutoEndReason: cleanAutoEndReason(r.runAutoEndReason),
    runPresentedSeconds: r.runEndedAt ? r.runPresentedSeconds : null,
    wrappedUpAt: r.wrapupAt ? r.wrapupAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    }
  })
}

/** The demo when it exists and the caller may see it; otherwise answers 404 and returns null. */
async function readableDemo(req: Request, res: Response): Promise<DemoRow | null> {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return null }
  const [row] = await db.select().from(demos).where(eq(demos.id, id.data)).limit(1)
  // A demo the caller may not see answers the same as one that does not exist.
  if (!row || !canSeeDemo(accessOf(req), req.user!.id, row)) { res.status(404).json(notFound); return null }
  return row
}

/** The text to keep with a demo's answers (`discoveryTextSnapshot()`): read from the questions as they are now. */
async function discoveryTexts(answers: Record<string, string>, before: Record<string, string>): Promise<Record<string, string>> {
  const ids = Object.keys(answers)
  const rows = ids.length === 0 ? [] : await db.select({ id: demoDiscoveryQuestions.id, question: demoDiscoveryQuestions.question })
    .from(demoDiscoveryQuestions).where(inArray(demoDiscoveryQuestions.id, ids))
  return discoveryTextSnapshot(answers, new Map(rows.map((r) => [r.id, r.question])), before)
}

async function painLabelFor(painId: string | null): Promise<string | null | 'missing'> {
  if (!painId) return null
  const [pain] = await db.select({ label: demoPains.label }).from(demoPains).where(eq(demoPains.id, painId)).limit(1)
  return pain ? pain.label : 'missing'
}

// GET /api/demos?scope=mine|team — the caller's own demos, or the demos of the
// teams they are on or lead. Newest meeting first. meta.isLeader says whether
// the page offers the leaders' board.
demosRouter.get('/', async (req, res) => {
  const access = accessOf(req)
  const scope = queryString(req, 'scope') === 'team' ? 'team' : 'mine'
  const canSeeTeam = seesTeamDemos(access)
  if (scope === 'team' && !canSeeTeam) { res.status(403).json(forbidden); return }
  const teams = readableDemoTeams(access)
  const where = scope === 'mine'
    ? eq(demos.userId, req.user!.id)
    : teams === 'all' ? undefined : inArray(demos.teamId, teams)
  const rows = await db.select().from(demos).where(where)
    .orderBy(sql`coalesce(${demos.scheduledStart}, ${demos.createdAt}) desc`)
    .limit(DEMO_LIST_MAX)
  res.json({ data: await summarize(rows, req.user!.id), error: null, meta: { canSeeTeam, isLeader: leadsAnyTeam(access) } })
})

// GET /api/demos/options?teamId= — what the Plan a Demo form offers for a team.
demosRouter.get('/options', async (req, res) => {
  const teamId = uuid.safeParse(queryString(req, 'teamId'))
  if (!teamId.success) { res.status(400).json(invalid); return }
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(teamId.data)) { res.status(403).json(forbidden); return }
  const productRows = await db.select({
    id: products.id, name: products.name, icon: products.icon, iconColor: products.iconColor,
    tagline: products.tagline, family: products.family, moduleLabel: products.moduleLabel,
  }).from(products)
    .innerJoin(productTeams, eq(productTeams.productId, products.id))
    .where(and(eq(productTeams.teamId, teamId.data), eq(products.demoStatus, 'published')))
    .orderBy(asc(products.name))
  const ids = productRows.map((p) => p.id)
  const [stepRows, roleRows, painRows, painLinks, outcomeRows, outcomeLinks, subtypes, discoveryRows, internalDomains, scriptUseCases] = await Promise.all([
    ids.length === 0 ? [] : db.select({
      id: demoSteps.id, productId: demoSteps.productId, useCaseId: demoSteps.useCaseId, position: demoSteps.position, title: demoSteps.title,
      durationMinutes: demoSteps.durationMinutes, optional: demoSteps.optional, role: demoSteps.role,
    }).from(demoSteps).where(stepsOfferedFor(ids)).orderBy(asc(demoSteps.position)),
    db.select().from(demoRoles).where(isNotNull(demoRoles.approvedAt)),
    // Pains and questions waiting for approval are offered too, marked Unapproved (v1.536.0).
    db.select().from(demoPains),
    db.select().from(demoPainProducts),
    db.select().from(demoOutcomes),
    db.select().from(demoOutcomeProducts),
    demoSubtypesForTeam(teamId.data),
    // Quick discovery asks choice questions only: the products' own and the ones kept for All products (v1.541.0).
    ids.length === 0 ? [] : db.select().from(demoDiscoveryQuestions)
      .where(and(eq(demoDiscoveryQuestions.kind, 'choice'), or(inArray(demoDiscoveryQuestions.productId, ids), isNull(demoDiscoveryQuestions.productId))))
      .orderBy(asc(demoDiscoveryQuestions.position)),
    demoInternalDomains(req.user!.email),
    scriptUseCasesFor(ids),
  ])
  const discoveryAsks = await asksForDiscovery(discoveryRows.map((q) => q.id))
  const linked = new Map<string, string[]>()
  for (const l of painLinks) linked.set(l.painId, [...(linked.get(l.painId) ?? []), l.productId])
  const outcomeProducts = new Map<string, string[]>()
  for (const l of outcomeLinks) outcomeProducts.set(l.outcomeId, [...(outcomeProducts.get(l.outcomeId) ?? []), l.productId])
  const data: DemoPlanningOptions = {
    products: productRows.map((p) => ({ ...p, steps: stepRows.filter((s) => s.productId === p.id) })),
    // The steps of the use cases kept for All products (v1.585.0): part of every plan, whatever products are picked.
    sharedSteps: stepRows.filter((s) => s.productId === null),
    useCases: scriptUseCases.map((u) => ({ id: u.id, productId: u.productId, title: u.title, goal: u.goal, successSignal: u.successSignal })),
    scriptUseCases,
    roles: roleRows.map((r): DemoRole => shapeDemoRole(r)),
    pains: await stampShaped(req, painRows, painRows.map((p): DemoPain => ({
      id: p.id, label: p.label, allProducts: p.allProducts,
      productIds: p.allProducts ? [] : linked.get(p.id) ?? [], updatedAt: p.updatedAt.toISOString(),
    }))),
    outcomes: await stampShaped(req, outcomeRows, outcomeRows.map((o): DemoOutcome => ({
      id: o.id, label: o.label, allProducts: o.allProducts,
      productIds: o.allProducts ? [] : outcomeProducts.get(o.id) ?? [], updatedAt: o.updatedAt.toISOString(),
    }))),
    subtypes,
    discovery: await stampShaped(req, discoveryRows, discoveryRows.map((q): DemoDiscoveryQuestion => ({
      id: q.id, productId: q.productId, position: q.position, kind: q.kind, groupLabel: q.groupLabel, question: q.question, hint: q.hint, options: q.options, updatedAt: q.updatedAt.toISOString(),
      // Where the question is asked (Ask During, v1.584.0), for the Run Timeline's marks.
      askDuring: discoveryAsks.get(q.id) ?? [],
    }))),
    internalDomains,
    you: { name: req.user!.displayName, email: req.user!.email || null },
  }
  res.json({ data, error: null, meta: {} })
})

// GET /api/demos/crm-snapshot?type=Opportunity&id= — a record's Sales Stage,
// Forecast Category, Amount, Close Date and owner as ImpactIQ last stored them
// on an activity (the nightly refresh), for the deal bar of a demo planned
// from a meeting. Only activities the caller may read: their own, or submitted
// in a team they can see. No CRM call; nothing found answers null.
demosRouter.get('/crm-snapshot', async (req, res) => {
  const type = queryString(req, 'type')
  const id = queryString(req, 'id')
  if (!isDemoCrmType(type) || !id || id.length > 255) { res.status(400).json(invalid); return }
  // Activities link only Opportunities and Accounts as their main record.
  if (type !== 'Opportunity' && type !== 'Account') { res.json({ data: null, error: null, meta: {} }); return }
  const userId = req.user!.id
  const teamIds = await getAccessibleTeamIds(userId)
  const readable = teamIds.length > 0
    ? or(eq(activities.userId, userId), and(eq(activities.status, 'submitted'), inArray(activities.teamId, teamIds)))
    : eq(activities.userId, userId)
  const [row] = await db.select({
    whatName: activities.crmWhatName, accountName: activities.crmAccountName,
    salesStage: activities.salesStage, forecastCategory: activities.forecastCategory, oppAmount: activities.oppAmount,
    closeDate: activities.crmOppCloseDate, formCloseDate: activities.oppCloseDate, ownerName: activities.crmOppOwnerName,
  }).from(activities)
    .where(and(eq(activities.crmWhatId, id), eq(activities.crmWhatType, type), eq(activities.isArchived, false), readable))
    .orderBy(desc(activities.updatedAt)).limit(1)
  if (!row) { res.json({ data: null, error: null, meta: {} }); return }
  const onOpp = type === 'Opportunity'
  const amount = row.oppAmount === null ? null : Number(row.oppAmount)
  const data: DemoCrmSnapshot = {
    accountName: row.accountName,
    salesStage: onOpp ? row.salesStage : null,
    forecastCategory: onOpp ? row.forecastCategory : null,
    amount: onOpp && amount !== null && Number.isFinite(amount) ? amount : null,
    closeDate: onOpp ? (row.closeDate ?? row.formCloseDate)?.slice(0, 10) ?? null : null,
    ownerName: onOpp ? row.ownerName : null,
  }
  res.json({ data, error: null, meta: {} })
})

const noteSelect = {
  id: activityNotes.id,
  activityId: activityNotes.activityId,
  activityTitle: activities.title,
  activityIsPrivateMeeting: activities.isPrivateMeeting,
  activityDate: activities.startDatetime,
  isPrivate: activityNotes.isPrivate,
  body: activityNotes.body,
  createdBy: activityNotes.createdBy,
} as const

function noteRef(r: { id: string; activityId: string; activityTitle: string; activityIsPrivateMeeting: boolean | null; activityDate: Date; isPrivate: boolean; body: string }, bodyMax?: number): DemoNoteRef {
  const privateMeeting = !!r.activityIsPrivateMeeting
  return {
    id: r.id,
    activityId: r.activityId,
    // A private meeting's subject is never sent, the same as on My Notes.
    activityTitle: privateMeeting ? null : r.activityTitle,
    activityIsPrivateMeeting: privateMeeting,
    activityDate: r.activityDate.toISOString(),
    isPrivate: r.isPrivate,
    body: bodyMax === undefined ? r.body : r.body.slice(0, bodyMax),
  }
}

/** True when every id is a note the caller wrote. Only those can be attached to their demo. */
async function ownsNotes(userId: string, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return true
  const rows = await db.select({ id: activityNotes.id }).from(activityNotes)
    .where(and(inArray(activityNotes.id, [...ids]), eq(activityNotes.createdBy, userId)))
  return rows.length === ids.length
}

// GET /api/demos/notes — the caller's own My Notes notes, newest first, to
// attach to a demo. Only the first part of each note is sent.
demosRouter.get('/notes', async (req, res) => {
  const rows = await db.select(noteSelect).from(activityNotes)
    .innerJoin(activities, eq(activities.id, activityNotes.activityId))
    .where(eq(activityNotes.createdBy, req.user!.id))
    .orderBy(desc(activityNotes.updatedAt))
    .limit(DEMO_NOTE_CHOICES_MAX)
  res.json({ data: rows.map((r) => noteRef(r, DEMO_NOTE_SNIPPET_MAX)), error: null, meta: {} })
})

// GET /api/demos/meetings — the caller's own Outlook meetings from a little
// before now to two weeks out, to pick the one a demo is for. meta says
// whether a calendar is connected and whether ImpactIQ may add a block to it.
demosRouter.get('/meetings', async (req, res) => {
  const userId = req.user!.id
  const { from, to } = demoMeetingWindow()
  const { connected, meetings } = await listDemoMeetings(userId, from, to)
  const [taken, logged] = await Promise.all([
    demosOnMeetings(userId, meetings.map((m) => m.id)),
    activitiesOnMeetings(userId, meetings.map((m) => m.id)),
  ])
  res.json({
    data: meetings.map((m) => meetingChoice(m, taken.get(m.id) ?? null, logged.get(m.id) ?? null)),
    error: null,
    meta: await demoCalendarMeta(userId, connected),
  })
})

/**
 * The caller's own meeting a demo is being put on, checked: 'missing' when it
 * is not one of their meetings, or the demo of theirs that already has it.
 */
async function pickedMeeting(userId: string, eventId: string, around: string | null | undefined, ownDemoId: string | null) {
  const meeting = await findDemoMeeting(userId, eventId, around ? new Date(around) : null)
  if (!meeting) return 'missing' as const
  const other = (await demosOnMeetings(userId, [eventId])).get(eventId)
  if (other && other !== ownDemoId) return { taken: other }
  return { meeting }
}

// GET /api/demos/activity/:activityId — what Plan a Demo starts from when it
// is opened from one of the caller's own activities: its name, time and
// length, and the demo already planned from it, if any.
demosRouter.get('/activity/:activityId', async (req, res) => {
  const id = uuid.safeParse(req.params['activityId'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [activity] = await db.select({
    id: activities.id, userId: activities.userId, teamId: activities.teamId, title: activities.title,
    start: activities.startDatetime, end: activities.endDatetime, subtypeId: activities.subtypeId, subtypeName: activities.subtypeName,
    status: activities.status, effortHours: activities.effortHours, notes: activities.notes, isPrivateMeeting: activities.isPrivateMeeting,
    outlookEventId: activities.outlookEventId, meetingOwner: activities.meetingOwner, attendees: activities.attendees,
    whatType: activities.crmWhatType, whatId: activities.crmWhatId, whatName: activities.crmWhatName, accountName: activities.crmAccountName,
    accountId: activities.crmAccountId,
    salesStage: activities.salesStage, forecastCategory: activities.forecastCategory, oppAmount: activities.oppAmount,
    closeDate: activities.crmOppCloseDate, formCloseDate: activities.oppCloseDate, repName: activities.crmOppOwnerName,
    typeName: teamActivityTypes.name, typeColor: teamActivityTypes.color,
  }).from(activities)
    .leftJoin(teamActivityTypes, eq(teamActivityTypes.id, activities.activityTypeId))
    .where(eq(activities.id, id.data)).limit(1)
  // Someone else's activity answers the same as one that does not exist.
  if (!activity || activity.userId !== req.user!.id) { res.status(404).json(notFound); return }
  const [[existing], productRows, [meeting], internalDomains] = await Promise.all([
    db.select({ id: demos.id }).from(demos).where(eq(demos.activityId, activity.id)).limit(1),
    db.select({ id: products.id, name: products.name }).from(activityProducts)
      .innerJoin(products, eq(products.id, activityProducts.productId))
      .where(eq(activityProducts.activityId, activity.id)),
    activity.outlookEventId
      ? db.select({ subject: outlookEvents.subject }).from(outlookEvents)
        .where(and(eq(outlookEvents.userId, activity.userId), eq(outlookEvents.id, activity.outlookEventId))).limit(1)
      : Promise.resolve([] as { subject: string | null }[]),
    demoInternalDomains(req.user!.email),
  ])
  const onOpp = activity.whatType === 'Opportunity'
  const amount = activity.oppAmount === null ? null : Number(activity.oppAmount)
  const crm: DemoCrmLink | null = activity.whatId && activity.whatName && isDemoCrmType(activity.whatType)
    ? {
      type: activity.whatType, id: activity.whatId, name: activity.whatName, accountName: activity.accountName,
      accountId: onOpp ? activity.accountId : null,
      salesStage: onOpp ? activity.salesStage : null, forecastCategory: onOpp ? activity.forecastCategory : null,
      amount: onOpp && amount !== null && Number.isFinite(amount) ? amount : null,
      closeDate: onOpp ? (activity.closeDate ?? activity.formCloseDate)?.slice(0, 10) ?? null : null,
      ownerName: onOpp ? activity.repName : null,
    }
    : null
  const privateMeeting = !!activity.isPrivateMeeting
  const details: DemoActivityDetails = {
    typeName: activity.typeName, typeColor: activity.typeColor, status: activity.status,
    subtypeName: activity.subtypeName,
    start: activity.start.toISOString(), end: activity.end.toISOString(), effortHours: Number(activity.effortHours),
    // A private meeting's subject is never sent (CLAUDE.md §7).
    meetingSubject: privateMeeting || !activity.outlookEventId ? null : meeting?.subject ?? activity.title,
    isPrivateMeeting: privateMeeting,
    meetingOwner: activity.meetingOwner,
    crm,
    companyName: demoCompanyName(crm) ?? activity.accountName,
    products: productRows,
    invitees: readAttendees(activity.attendees).map((a) => ({
      name: a.name ?? a.email ?? '',
      email: a.email ?? null,
      internal: isInternalEmail(a.email, internalDomains),
      addedInImpactIQ: !!a.addedInImpactIQ,
    })),
    notes: activity.notes ?? '',
  }
  const data: DemoActivityLink = {
    activityId: activity.id,
    teamId: activity.teamId,
    title: activity.title,
    scheduledStart: activity.start.toISOString(),
    meetingMinutes: meetingMinutesBetween(activity.start, activity.end),
    subtypeId: activity.subtypeId,
    demoId: existing?.id ?? null,
    details,
  }
  res.json({ data, error: null, meta: {} })
})

/** Email domains counted as ours: Admin's Outlook internal domains, else the caller's own (as Outlook write-back does). */
async function demoInternalDomains(callerEmail: string | null | undefined): Promise<string[]> {
  const { internalEmailDomains } = await getOutlookSyncSettings()
  if (internalEmailDomains.length > 0) return internalEmailDomains
  const at = (callerEmail ?? '').lastIndexOf('@')
  return at > 0 ? [callerEmail!.slice(at + 1).toLowerCase()] : []
}

/**
 * People added on Plan a Demo go on the demo's activity as attendees marked
 * addedInImpactIQ: never on the Outlook meeting, and nobody is emailed.
 */
async function addPeopleToActivity(activityId: string, people: readonly { name: string; email?: string }[]): Promise<void> {
  if (people.length === 0) return
  const [a] = await db.select({ attendees: activities.attendees }).from(activities).where(eq(activities.id, activityId)).limit(1)
  if (!a) return
  const before = readAttendees(a.attendees)
  const next = withAddedAttendees(a.attendees, people)
  if (next.length === before.length) return
  await db.update(activities).set({ attendees: next, updatedAt: new Date() }).where(eq(activities.id, activityId))
}

// POST /api/demos — plan a demo for one of the caller's teams.
demosRouter.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const body = parsed.data
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(body.teamId)) { res.status(403).json(forbidden); return }
  const ids = [...new Set(body.productIds)]
  const plannable = await plannableProductIds(body.teamId, ids)
  if (ids.some((id) => !plannable.has(id))) { res.status(400).json(productUnavailable); return }
  const painLabel = await painLabelFor(body.painId)
  if (painLabel === 'missing') { res.status(400).json(painMissing); return }
  const answers = cleanDiscoveryAnswers(body.discoveryAnswers)
  const questionTexts = await discoveryTexts(answers, {})
  let activityRecordType: string | null = null
  if (body.activityId) {
    const [activity] = await db.select({ userId: activities.userId, teamId: activities.teamId, whatId: activities.crmWhatId, whatType: activities.crmWhatType }).from(activities)
      .where(eq(activities.id, body.activityId)).limit(1)
    if (!activity || activity.userId !== req.user!.id || activity.teamId !== body.teamId) { res.status(400).json(activityUnavailable); return }
    const [existing] = await db.select({ id: demos.id }).from(demos).where(eq(demos.activityId, body.activityId)).limit(1)
    if (existing) { res.status(409).json({ data: null, error: 'errors.demos.activity_has_demo', meta: { demoId: existing.id } }); return }
    if (activity.whatId) activityRecordType = activity.whatType
  }
  // The activity's own record wins; a record picked on the form counts only when the activity has none.
  const recordProblem = await demoRecordProblem({ recordType: activityRecordType ?? body.crmLink?.type, dealName: body.dealName, noDeal: body.noDeal })
  if (recordProblem) { res.status(400).json(recordProblem); return }
  const attach = [...new Set(body.noteIds)]
  if (!(await ownsNotes(req.user!.id, attach))) { res.status(400).json(noteUnavailable); return }
  const template = body.templateId ? await readableDemoTemplate(body.templateId, req.user!.id) : null
  if (body.templateId && !template) { res.status(400).json(templateUnavailable); return }
  const subtype = await demoSubtypeFor(body.teamId, body.subtypeId)
  if (subtype === 'missing') { res.status(400).json(subtypeUnavailable); return }
  // A demo planned from an activity is on that activity's meeting already.
  let start = body.scheduledStart ? new Date(body.scheduledStart) : null
  let minutes = body.meetingMinutes
  let eventId: string | null = null
  if (body.outlookEventId && !body.activityId) {
    const picked = await pickedMeeting(req.user!.id, body.outlookEventId, body.scheduledStart, null)
    if (picked === 'missing') { res.status(400).json(meetingUnavailable); return }
    if ('taken' in picked) { res.status(409).json({ data: null, error: 'errors.demos.meeting_has_demo', meta: { demoId: picked.taken } }); return }
    // The meeting's own time and length, whatever the form sent.
    start = picked.meeting.start
    minutes = meetingMinutesBetween(picked.meeting.start, picked.meeting.end)
    eventId = picked.meeting.id
  }
  const wantsBlock = body.calendarBlock && !body.activityId && !eventId
  if (wantsBlock && (!start || minutes === null)) { res.status(400).json(invalid); return }
  const outcomes = cleanExpectedOutcomes(body.expectedOutcomes)
  const customOutcomes = await customOutcomesFor(body.customOutcomeIds, [])
  let row = await db.transaction(async (tx) => {
    const [created] = await tx.insert(demos).values({
      userId: req.user!.id,
      teamId: body.teamId,
      activityId: body.activityId,
      outlookEventId: eventId,
      title: body.title,
      dealName: body.dealName || null,
      noDeal: body.noDeal,
      meetingMinutes: minutes,
      scheduledStart: start,
      painId: body.painId,
      painLabel,
      roles: cleanDemoRoles(body.roles),
      customerPeople: cleanCustomerPeople(body.customerPeople, cleanDemoRoles(body.roles)),
      internalPeople: cleanInternalPeople(body.internalPeople),
      partnerPeople: cleanPartnerPeople(body.partnerPeople),
      presenters: cleanPresenters(body.presenters, ids, { internal: cleanInternalPeople(body.internalPeople), partner: cleanPartnerPeople(body.partnerPeople) }),
      expectedOutcomes: outcomes,
      expectedOutcomeOther: outcomes.includes('other') ? body.expectedOutcomeOther : '',
      customOutcomes,
      notes: body.notes,
      templateId: template?.id ?? null,
      templateName: template?.name ?? null,
      subtypeId: subtype?.id ?? null,
      subtypeName: subtype?.name ?? null,
      discoveryAnswers: answers,
      discoveryAdded: cleanDiscoveryAdded(body.discoveryAdded),
      script: cleanDemoScript(body.script),
      discoveryQuestions: questionTexts,
      // A demo planned from an activity reads the activity's CRM record instead, when it has one.
      ...crmColumns(activityRecordType ? null : body.crmLink),
    }).returning()
    await tx.insert(demoProducts).values(ids.map((productId, position) => ({ demoId: created!.id, productId, position })))
    if (attach.length > 0) await tx.insert(demoNotes).values(attach.map((noteId, position) => ({ demoId: created!.id, noteId, position })))
    return created!
  })
  // The block is made after the demo is saved, so a calendar that can't be written never loses the demo.
  let calendar: DemoCalendarResult | undefined
  if (wantsBlock && start && minutes !== null) {
    if (!(await demoCalendarMeta(req.user!.id, true)).canWrite) calendar = 'reconnect'
    else {
      const block = await saveDemoCalendarBlock({ userId: req.user!.id, title: row.title, start, minutes, eventId: null })
      calendar = block.result
      if (block.result === 'created' && block.eventId) {
        const [next] = await db.update(demos).set({ outlookEventId: block.eventId, outlookBlock: true }).where(eq(demos.id, row.id)).returning()
        row = next!
      }
    }
  }
  if (body.activityId) await addPeopleToActivity(body.activityId, [...cleanCustomerPeople(body.customerPeople, cleanDemoRoles(body.roles)), ...cleanPartnerPeople(body.partnerPeople), ...cleanInternalPeople(body.internalPeople)])
  await emitDemoEvent('demo.planned', row.id)
  const [summary] = await summarize([row], req.user!.id)
  res.status(201).json({ data: summary, error: null, meta: calendar ? { calendar } : {} })
})

/**
 * The activity a demo was planned from and the Project on it. A teammate gets
 * them only once the activity is submitted; a private meeting's name is never sent.
 */
async function linkedActivity(row: DemoRow, callerId: string): Promise<{ activity: DemoActivityRef | null; project: DemoProjectRef | null }> {
  if (!row.activityId) return { activity: null, project: null }
  const [a] = await db.select({
    id: activities.id, userId: activities.userId, status: activities.status, title: activities.title, isPrivateMeeting: activities.isPrivateMeeting,
    start: activities.startDatetime, effortHours: activities.effortHours,
    relatedName: activities.crmRelatedName, evalStatus: activities.crmEvalStatus, evalStage: activities.crmEvalStage, evalType: activities.crmEvalType,
    evalStart: activities.crmEvalStartDate, evalEnd: activities.crmEvalEndDate,
  }).from(activities).where(eq(activities.id, row.activityId)).limit(1)
  if (!a || (a.status !== 'submitted' && a.userId !== callerId)) return { activity: null, project: null }
  return {
    activity: { id: a.id, title: a.isPrivateMeeting ? null : a.title, start: a.start.toISOString(), effortHours: Number(a.effortHours), status: a.status },
    project: a.relatedName
      ? { name: a.relatedName, status: a.evalStatus, stage: a.evalStage, type: a.evalType, startDate: a.evalStart, endDate: a.evalEnd }
      : null,
  }
}

// GET /api/demos/:id/history — the activities ImpactIQ knows for this demo's
// Opportunity and for the rest of its Account, grouped by Opportunity. Only
// activities the caller may read: submitted ones in teams they can see, and
// their own.
demosRouter.get('/:id/history', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  const me = req.user!.id
  const empty: DemoHistory = { opportunity: null, account: null, groups: [] }
  if (!row.activityId) { res.json({ data: empty, error: null, meta: {} }); return }
  const [own] = await db.select({
    userId: activities.userId, status: activities.status, whatId: activities.crmWhatId, whatType: activities.crmWhatType, whatName: activities.crmWhatName,
    accountId: activities.crmAccountId, accountName: activities.crmAccountName,
  }).from(activities).where(eq(activities.id, row.activityId)).limit(1)
  if (!own || (own.status !== 'submitted' && own.userId !== me)) { res.json({ data: empty, error: null, meta: {} }); return }
  // An activity linked straight to an Account has the Account as its "what".
  const accountId = own.accountId ?? (own.whatType === 'Account' ? own.whatId : null)
  const accountName = own.accountName ?? (own.whatType === 'Account' ? own.whatName : null)
  const opportunityId = own.whatType === 'Opportunity' ? own.whatId : null
  const matches = [
    ...(opportunityId ? [eq(activities.crmWhatId, opportunityId)] : []),
    ...(accountId ? [eq(activities.crmAccountId, accountId), eq(activities.crmWhatId, accountId)] : []),
  ]
  if (matches.length === 0) { res.json({ data: empty, error: null, meta: {} }); return }
  const teams = await getAccessibleTeamIds(me)
  const found = await db.select({
    id: activities.id, userId: activities.userId, title: activities.title, isPrivateMeeting: activities.isPrivateMeeting,
    start: activities.startDatetime, effortHours: activities.effortHours,
    whatId: activities.crmWhatId, whatType: activities.crmWhatType, whatName: activities.crmWhatName, stage: activities.salesStage,
    typeName: teamActivityTypes.name, typeIcon: teamActivityTypes.icon, typeColor: teamActivityTypes.color,
    ownerName: users.displayName,
  }).from(activities)
    .innerJoin(teamActivityTypes, eq(teamActivityTypes.id, activities.activityTypeId))
    .innerJoin(users, eq(users.id, activities.userId))
    .where(and(
      or(...matches),
      eq(activities.isArchived, false),
      or(eq(activities.userId, me), teams.length > 0 ? and(eq(activities.status, 'submitted'), inArray(activities.teamId, teams)) : undefined),
    ))
    .orderBy(desc(activities.startDatetime))
    .limit(DEMO_HISTORY_MAX)
  // The demo planned from each activity, for the ones the caller can open.
  const linked = found.length === 0 ? [] : await db.select({ id: demos.id, activityId: demos.activityId, userId: demos.userId, teamId: demos.teamId })
    .from(demos).where(inArray(demos.activityId, found.map((f) => f.id)))
  const demoOf = new Map(linked.filter((d) => canSeeDemo(accessOf(req), me, d)).map((d) => [d.activityId, d.id]))

  const byKey = new Map<string, DemoHistoryGroup>()
  for (const f of found) {
    const onOpportunity = f.whatType === 'Opportunity' && !!f.whatId
    const key = onOpportunity ? `o:${f.whatId}` : 'account'
    const group = byKey.get(key) ?? {
      kind: onOpportunity ? 'opportunity' as const : 'account' as const,
      name: onOpportunity ? f.whatName : accountName,
      stage: null,
      isCurrent: onOpportunity ? f.whatId === opportunityId : opportunityId === null,
      hours: 0,
      activities: [],
    }
    // Newest first, so the first stage seen is the latest one.
    if (onOpportunity && group.stage === null) group.stage = f.stage
    group.hours = Math.round((group.hours + Number(f.effortHours)) * 100) / 100
    group.activities.push({
      id: f.id, title: f.isPrivateMeeting ? null : f.title, typeName: f.typeName, typeIcon: f.typeIcon, typeColor: f.typeColor,
      start: f.start.toISOString(), effortHours: Number(f.effortHours), ownerName: f.ownerName, isOwner: f.userId === me,
      demoId: demoOf.get(f.id) ?? null, isCurrent: f.id === row.activityId,
    })
    byKey.set(key, group)
  }
  // This demo's own group first, then the other Opportunities by their latest activity, then the Account's own.
  const rank = (g: DemoHistoryGroup): number => (g.isCurrent ? 0 : g.kind === 'opportunity' ? 1 : 2)
  const groups = [...byKey.values()].sort((x, y) => rank(x) - rank(y) || y.activities[0]!.start.localeCompare(x.activities[0]!.start))
  const data: DemoHistory = {
    opportunity: opportunityId ? { name: own.whatName ?? '' } : null,
    account: accountId ? { name: accountName ?? '' } : null,
    groups,
  }
  res.json({ data, error: null, meta: {} })
})

// GET /api/demos/:id/review/choices — the After The Demo items the owner's Review tab offers:
// approved, or the owner's own, for every product or one of this demo's (v1.582.0).
demosRouter.get('/:id/review/choices', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  if (row.userId !== req.user!.id) { res.status(403).json(forbidden); return }
  res.json({ data: await reviewChoicesForDemo(req, await demoProductIdsOf(row.id)), error: null, meta: {} })
})

async function demoProductIdsOf(demoId: string): Promise<string[]> {
  return (await db.select({ productId: demoProducts.productId }).from(demoProducts).where(eq(demoProducts.demoId, demoId))).map((p) => p.productId)
}

const reviewInvalid = { data: null, error: 'errors.demos.review_invalid', meta: {} }
const reviewNeedsAssessment = { data: null, error: 'errors.demos.review_needs_assessment', meta: {} }

const PICK_COLUMNS: Record<DemoReviewPickKind, 'reviewAssessment' | 'reviewSentiment' | 'reviewNextStep'> = {
  assessment: 'reviewAssessment', sentiment: 'reviewSentiment', next_step: 'reviewNextStep',
}

// PATCH /api/demos/:id/review — the owner records what came of the demo and its follow-ups.
// Saving a disposition marks the demo completed; clearing it takes the whole review back
// (a demo that was run stays run). A Completed demo needs its Technical Assessment and
// Technical Sentiment; a No-Show or Cancelled one keeps neither.
demosRouter.patch('/:id/review', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  if (row.userId !== req.user!.id) { res.status(403).json(forbidden); return }
  const parsed = reviewSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const body = parsed.data
  const disposition: DemoDisposition | null = body.disposition === undefined ? (isDemoDisposition(row.disposition) ? row.disposition : null) : body.disposition
  const needsAssessment = dispositionNeedsAssessment(disposition)
  const inputs: Record<DemoReviewPickKind, PickInput | null | undefined> = { assessment: body.assessment, sentiment: body.sentiment, next_step: body.nextStep }
  // Assessment and Sentiment only go with a Completed demo; nothing is picked before a disposition.
  if (!needsAssessment && (inputs.assessment || inputs.sentiment)) { res.status(400).json(reviewInvalid); return }
  if (disposition === null && inputs.next_step) { res.status(400).json(reviewInvalid); return }

  const productIds = await demoProductIdsOf(row.id)
  const picks = {} as Record<DemoReviewPickKind, DemoReviewPick | null>
  for (const kind of ['assessment', 'sentiment', 'next_step'] as const) {
    const current = cleanReviewPick(row[PICK_COLUMNS[kind]])
    const input = inputs[kind]
    if (input === undefined) { picks[kind] = current; continue }
    if (input === null) { picks[kind] = null; continue }
    // A write-in adds an item to the install's list, which an access link session may not do (v1.609.0).
    if ('writeIn' in input && req.accessLinkId) { res.status(403).json({ data: null, error: 'errors.demo_access.read_only', meta: {} }); return }
    const pick = await resolveReviewPick(req, kind, input, productIds, current)
    if (pick === 'invalid') { res.status(400).json(reviewInvalid); return }
    picks[kind] = pick
  }
  if (!needsAssessment) { picks.assessment = null; picks.sentiment = null }
  if (disposition === null) picks.next_step = null
  if (needsAssessment && (!picks.assessment || !picks.sentiment)) { res.status(400).json(reviewNeedsAssessment); return }

  let followUps
  if (body.followUps !== undefined) {
    const chosen = await followUpChoicesById(req.user!.id, body.followUps.flatMap((f) => (f.choiceId ? [f.choiceId] : [])))
    const before = new Map(cleanFollowUps(row.followUps).map((f) => [f.id, f]))
    followUps = cleanFollowUps(body.followUps.map((f) => {
      // A follow-up keeps the icon of the item it came from, even once that item is gone.
      const choice = f.choiceId ? chosen.get(f.choiceId) : undefined
      const kept = f.choiceId && !choice && before.get(f.id)?.choiceId === f.choiceId ? before.get(f.id) : undefined
      return { ...f, choiceId: choice?.id ?? kept?.choiceId ?? null, icon: choice?.icon ?? kept?.icon ?? null, iconColor: choice?.iconColor ?? kept?.iconColor ?? null }
    }))
  }

  const wasReviewed = isDemoDisposition(row.disposition)
  const reviewChange = disposition === null
    // Taking the review back leaves a demo that was run as run, not as planned again.
    ? (wasReviewed ? { status: row.runStartedAt ? 'in_progress' as const : 'planned' as const, reviewedAt: null } : {})
    : { status: 'completed' as const, reviewedAt: row.reviewedAt ?? new Date() }
  const changes = definedEntries({ outcomeSummary: body.outcomeSummary, followUps })
  const [updated] = await db.update(demos).set({
    ...changes,
    ...reviewChange,
    disposition,
    reviewAssessment: picks.assessment,
    reviewSentiment: picks.sentiment,
    reviewNextStep: picks.next_step,
    updatedAt: new Date(),
  }).where(eq(demos.id, row.id)).returning()
  // Raised when the review is saved or its disposition, assessment or sentiment changes, not for notes alone.
  const changed = disposition !== row.disposition
    || picks.assessment?.choiceId !== cleanReviewPick(row.reviewAssessment)?.choiceId
    || picks.sentiment?.choiceId !== cleanReviewPick(row.reviewSentiment)?.choiceId
  if (disposition !== null && changed) await emitDemoEvent('demo.reviewed', row.id)
  const [summary] = await summarize([updated!], req.user!.id)
  res.json({ data: summary, error: null, meta: {} })
})

// The demo AI assessment (the Coaching tab, services/demos/assessment.ts).
// The presenter reads the coaching; leaders also read the levels and scores
// and give their own overall score; a teammate gets visible: false.
const leaderScoreSchema = z.object({
  score: z.number().int().min(DEMO_LEADER_SCORES[0]).max(DEMO_LEADER_SCORES[DEMO_LEADER_SCORES.length - 1]!).nullable().optional(),
  note: z.string().trim().max(DEMO_LEADER_NOTE_MAX).optional(),
}).refine((v) => v.score !== undefined || v.note !== undefined)
// Each run is one or more AI calls: a few a minute per person is plenty.
const assessmentRunLimit = rateLimit({ windowMs: 60_000, max: 4, keyFn: (req) => req.user!.id })

// GET /api/demos/:id/assessment
demosRouter.get('/:id/assessment', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  res.json({ data: await buildDemoAssessmentView(req.user!.id, row), error: null, meta: {} })
})

// GET /api/demos/:id/coaching-patterns — what keeps coming up across the presenter's coached demos.
demosRouter.get('/:id/coaching-patterns', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  res.json({ data: await buildCoachingPatterns(req.user!.id, row), error: null, meta: {} })
})

// POST /api/demos/:id/assessment/run — the presenter runs it on the call
// transcript attached to the demo (routes/demoTranscript.ts, v1.583.0).
demosRouter.post('/:id/assessment/run', assessmentRunLimit, async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  if (row.userId !== req.user!.id) { res.status(403).json(forbidden); return }
  let result
  try {
    result = await runDemoAssessment(req.user!.id, row)
  } catch (err) {
    if (err instanceof GongError) { res.status(502).json({ data: null, error: err.code, meta: {} }); return }
    throw err
  }
  if (!result.ok) { res.status(result.status).json({ data: null, error: result.error, meta: {} }); return }
  res.json({ data: await buildDemoAssessmentView(req.user!.id, row), error: null, meta: {} })
})

// PATCH /api/demos/:id/assessment/leader — a leader's own overall score and note.
demosRouter.patch('/:id/assessment/leader', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  const parsed = leaderScoreSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const result = await setDemoLeaderScore(req.user!.id, row, parsed.data)
  if (!result.ok) { res.status(result.status).json({ data: null, error: result.error, meta: {} }); return }
  res.json({ data: await buildDemoAssessmentView(req.user!.id, row), error: null, meta: {} })
})

// GET /api/demos/:id — the demo, its plan and the content to prepare from.
demosRouter.get('/:id', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  const [summary] = await summarize([row], req.user!.id)
  const ids = summary!.products.map((p) => p.id)
  // The demo's products in its order, then what is kept for All products (v1.541.0).
  const rank = (productId: string | null): number => (productId === null ? ids.length : ids.indexOf(productId))
  const byProduct = <T extends { productId: string | null; position: number }>(rows: T[]): T[] =>
    [...rows].sort((a, b) => rank(a.productId) - rank(b.productId) || a.position - b.position)
  const none = ids.length === 0
  const [steps, discovery, objections, competitors, closing, attached, personaRows, useCaseRows] = await Promise.all([
    none ? [] : db.select().from(demoSteps).where(stepsOfferedFor(ids)),
    none ? [] : db.select().from(demoDiscoveryQuestions).where(and(or(inArray(demoDiscoveryQuestions.productId, ids), isNull(demoDiscoveryQuestions.productId)), isNotNull(demoDiscoveryQuestions.approvedAt))),
    none ? [] : db.select().from(demoObjections).where(and(or(inArray(demoObjections.productId, ids), isNull(demoObjections.productId)), isNotNull(demoObjections.approvedAt))),
    none ? [] : db.select().from(demoCompetitorCards).where(and(or(inArray(demoCompetitorCards.productId, ids), isNull(demoCompetitorCards.productId)), isNotNull(demoCompetitorCards.approvedAt))),
    none ? [] : db.select({ id: products.id, name: products.name, question: products.closingQuestion }).from(products).where(inArray(products.id, ids)),
    db.select(noteSelect).from(demoNotes)
      .innerJoin(activityNotes, eq(activityNotes.id, demoNotes.noteId))
      .innerJoin(activities, eq(activities.id, activityNotes.activityId))
      .where(eq(demoNotes.demoId, row.id))
      .orderBy(asc(demoNotes.position)),
    row.roles.length === 0 ? [] : db.select().from(demoRoles).where(isNotNull(demoRoles.approvedAt)),
    planUseCases(ids),
  ])
  // A note marked private stays with its author and App Admins, the same as on My Notes; a leader reading the demo does not get it.
  const seesPrivate = accessOf(req).isAppAdmin
  const attachedNotes = attached.filter((n) => !n.isPrivate || n.createdBy === req.user!.id || seesPrivate).map((n) => noteRef(n))
  const iso = <T extends { updatedAt: Date }>(r: T): Omit<T, 'updatedAt'> & { updatedAt: string } => ({ ...r, updatedAt: r.updatedAt.toISOString() })
  const { activity, project } = await linkedActivity(row, req.user!.id)
  // Where each question is asked (Ask During, v1.584.0): the presenter view marks it on those steps.
  const discoveryAsks = await asksForDiscovery(discovery.map((q) => q.id))
  // The presenter's script decides the middle of the plan (v1.571.0); with none picked the plan is fitted to the meeting.
  const plan = buildDemoPlan<DemoStep>(ids, steps.map((s) => iso(s)), row.meetingMinutes, summary!.script)
  // A scripted demo names only the use cases its script picked (v1.585.0): the opening and closing steps are the
  // demo's own, so the use case one of them comes from is not listed unless it was picked too.
  const scriptedIds = scriptedUseCaseIds(summary!.script, steps) ?? []
  const data: DemoDetail = {
    ...summary!,
    plan,
    // In the script's order when the plan follows one, else the ones kept for All products and then the demo's
    // products in its order (every use case with a step, shown or cut for time).
    useCases: plan.scripted
      ? scriptedIds.flatMap((id) => useCaseRows.filter((u) => u.id === id))
      : [null, ...ids].flatMap((id) => useCaseRows.filter((u) => u.productId === id && steps.some((st) => st.useCaseId === u.id))),
    activity,
    project,
    attachedNotes,
    discovery: byProduct(discovery).map((r) => ({ ...iso(r), askDuring: discoveryAsks.get(r.id) ?? [] })) satisfies DemoDiscoveryQuestion[],
    objections: byProduct(objections).map((r) => iso(r)) satisfies DemoObjection[],
    competitors: byProduct(competitors).map((r) => iso(r)) satisfies DemoCompetitorCard[],
    // The profiles of the approved personas this demo lists (v1.540.0), in its order.
    personas: personasForLabels(personaRows.map((r) => shapeDemoRole(r)), row.roles),
    closingQuestions: ids.flatMap((id) => {
      const p = closing.find((c) => c.id === id)
      return p && p.question.trim() ? [{ productId: p.id, productName: p.name, question: p.question }] : []
    }),
  }
  res.json({ data, error: null, meta: {} })
})

// GET /api/demos/:id/activity-candidates — the owner's activities a demo whose activity was deleted can be
// linked to (v1.542.0): in the demo's team, not deleted, with no demo of their own. Those on the record the demo
// keeps come first, then the nearest to the demo's time.
demosRouter.get('/:id/activity-candidates', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  if (row.userId !== req.user!.id) { res.status(403).json(forbidden); return }
  if (row.activityId) { res.json({ data: [] as DemoActivityCandidate[], error: null, meta: {} }); return }
  const taken = db.select({ id: demos.activityId }).from(demos).where(isNotNull(demos.activityId))
  const around = row.scheduledStart ?? row.deletedActivityStart ?? new Date()
  const found = await db.select({
    id: activities.id, title: activities.title, isPrivateMeeting: activities.isPrivateMeeting, start: activities.startDatetime, status: activities.status,
    whatId: activities.crmWhatId, whatName: activities.crmWhatName, accountName: activities.crmAccountName,
    typeName: teamActivityTypes.name, typeColor: teamActivityTypes.color,
  }).from(activities)
    .leftJoin(teamActivityTypes, eq(teamActivityTypes.id, activities.activityTypeId))
    .where(and(
      eq(activities.userId, row.userId), eq(activities.teamId, row.teamId), eq(activities.isArchived, false),
      notInArray(activities.id, taken),
    ))
    .orderBy(sql`(${activities.crmWhatId} IS NOT NULL AND ${activities.crmWhatId} = ${row.crmWhatId ?? ''}) DESC`, sql`abs(extract(epoch from (${activities.startDatetime} - ${around.toISOString()}::timestamptz)))`)
    .limit(DEMO_ACTIVITY_CANDIDATES_MAX)
  const data: DemoActivityCandidate[] = found.map((f) => ({
    id: f.id, title: f.isPrivateMeeting ? null : f.title, start: f.start.toISOString(), status: f.status,
    typeName: f.typeName, typeColor: f.typeColor, crmName: f.whatName, accountName: f.accountName,
    sameRecord: !!row.crmWhatId && f.whatId === row.crmWhatId,
  }))
  res.json({ data, error: null, meta: {} })
})

// PUT /api/demos/:id/activity { activityId } — the owner links a demo whose activity was deleted to another of
// their activities (v1.542.0). The demo takes the activity's time; its kept record stays as the fallback when the
// new activity has no record of its own.
// The link from a demo with no activity to one of the owner's activities (PUT /:id/activity, and PATCH with
// activityId since v1.578.0): what it writes, and the activity's record type for the deal check.
type ActivityLink = { set: Partial<typeof demos.$inferInsert>; recordType: string | null; activityHasRecord: boolean }
async function activityLinkFor(row: typeof demos.$inferSelect, activityId: string): Promise<ActivityLink | { status: number; body: unknown }> {
  const [activity] = await db.select({
    userId: activities.userId, teamId: activities.teamId, isArchived: activities.isArchived, whatId: activities.crmWhatId,
    whatType: activities.crmWhatType, start: activities.startDatetime, end: activities.endDatetime,
  }).from(activities).where(eq(activities.id, activityId)).limit(1)
  if (!activity || activity.userId !== row.userId || activity.teamId !== row.teamId || activity.isArchived) return { status: 400, body: activityUnavailable }
  const [existing] = await db.select({ id: demos.id }).from(demos).where(eq(demos.activityId, activityId)).limit(1)
  if (existing) return { status: 409, body: { data: null, error: 'errors.demos.activity_has_demo', meta: { demoId: existing.id } } }
  return {
    // The activity's own record wins from now on; the kept one stays only when it has none.
    recordType: activity.whatId ? activity.whatType : row.crmWhatType,
    activityHasRecord: !!activity.whatId,
    set: {
      activityId,
      ...(activity.whatId ? { ...crmColumns(null), crmWhatDeleted: false, crmAccountDeleted: false } : {}),
      deletedActivityTitle: null, deletedActivityStart: null, activityDeletedAt: null,
      // A calendar block ImpactIQ made stays where it is; the demo is on the activity's meeting now.
      ...(row.outlookBlock ? {} : { outlookEventId: null }),
      scheduledStart: activity.start,
      meetingMinutes: meetingMinutesBetween(activity.start, activity.end),
    },
  }
}

demosRouter.put('/:id/activity', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  if (row.userId !== req.user!.id) { res.status(403).json(forbidden); return }
  if (row.activityId) { res.status(409).json({ data: null, error: 'errors.demos.demo_has_activity', meta: {} }); return }
  const parsed = z.object({ activityId: uuid }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const link = await activityLinkFor(row, parsed.data.activityId)
  if ('status' in link) { res.status(link.status).json(link.body); return }
  const recordProblem = await demoRecordProblem({ recordType: link.recordType, dealName: row.dealName, noDeal: row.noDeal })
  if (recordProblem) { res.status(400).json(recordProblem); return }
  const [saved] = await db.update(demos).set({ ...link.set, updatedAt: new Date() }).where(eq(demos.id, row.id)).returning()
  const [summary] = await summarize([saved!], req.user!.id)
  res.json({ data: summary, error: null, meta: {} })
})

// PATCH /api/demos/:id — the owner changes a demo that has not been run yet.
demosRouter.patch('/:id', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  if (row.userId !== req.user!.id) { res.status(403).json(forbidden); return }
  if (row.status !== 'planned') { res.status(409).json({ data: null, error: 'errors.demos.demo_not_editable', meta: {} }); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const body = parsed.data
  // v1.578.0: a demo with no activity can take one in the same save (the form's picked or new activity).
  let link: ActivityLink | null = null
  if (body.activityId !== undefined && body.activityId !== row.activityId) {
    if (row.activityId) { res.status(409).json({ data: null, error: 'errors.demos.demo_has_activity', meta: {} }); return }
    const found = await activityLinkFor(row, body.activityId)
    if ('status' in found) { res.status(found.status).json(found.body); return }
    link = found
  }
  const hasActivity = !!row.activityId || !!link
  // The record after this change: the activity's when it has one, else the demo's own (picked now, kept, or
  // cleared by a link to an activity with a record).
  let activityRecordType: string | null = null
  if (link) activityRecordType = link.activityHasRecord ? link.recordType : null
  else if (row.activityId) {
    const [act] = await db.select({ whatId: activities.crmWhatId, whatType: activities.crmWhatType }).from(activities).where(eq(activities.id, row.activityId)).limit(1)
    activityRecordType = act?.whatId ? act.whatType : null
  }
  const recordType = activityRecordType ?? (body.crmLink !== undefined ? body.crmLink?.type ?? null : row.crmWhatType)
  const recordProblem = await demoRecordProblem({ recordType, dealName: body.dealName !== undefined ? body.dealName : row.dealName, noDeal: body.noDeal ?? row.noDeal })
  if (recordProblem) { res.status(400).json(recordProblem); return }
  let nextProducts: string[] | null = null
  if (body.productIds !== undefined) {
    nextProducts = [...new Set(body.productIds)]
    const current = await db.select({ productId: demoProducts.productId }).from(demoProducts).where(eq(demoProducts.demoId, row.id))
    const kept = new Set(current.map((c) => c.productId))
    // A product already on the demo stays allowed after it is retired; only added ones must be plannable.
    const added = nextProducts.filter((id) => !kept.has(id))
    const plannable = await plannableProductIds(row.teamId, added)
    if (added.some((id) => !plannable.has(id))) { res.status(400).json(productUnavailable); return }
  }
  let painLabel: string | null | undefined
  // Clearing the pain also clears a label kept from a pain deleted since.
  if (body.painId !== undefined && (body.painId === null || body.painId !== row.painId)) {
    const found = await painLabelFor(body.painId)
    if (found === 'missing') { res.status(400).json(painMissing); return }
    painLabel = found
  }
  const answers = body.discoveryAnswers === undefined ? undefined : cleanDiscoveryAnswers(body.discoveryAnswers)
  const questionTexts = answers === undefined ? undefined : await discoveryTexts(answers, row.discoveryQuestions ?? {})
  const attach = body.noteIds === undefined ? null : [...new Set(body.noteIds)]
  if (attach && !(await ownsNotes(req.user!.id, attach))) { res.status(400).json(noteUnavailable); return }
  // Sent only when the form started again from a template, or cleared it.
  const template = body.templateId ? await readableDemoTemplate(body.templateId, req.user!.id) : null
  if (body.templateId && !template) { res.status(400).json(templateUnavailable); return }
  // An unchanged Subtype is kept as it is, so one renamed or deleted since still shows its name.
  const subtype = body.subtypeId === undefined || body.subtypeId === row.subtypeId ? undefined : await demoSubtypeFor(row.teamId, body.subtypeId)
  if (subtype === 'missing') { res.status(400).json(subtypeUnavailable); return }
  const outcomes = body.expectedOutcomes === undefined ? undefined : cleanExpectedOutcomes(body.expectedOutcomes)
  const keepsOther = (outcomes ?? cleanExpectedOutcomes(row.expectedOutcomes)).includes('other')
  const customOutcomes = body.customOutcomeIds === undefined ? undefined : await customOutcomesFor(body.customOutcomeIds, cleanCustomOutcomes(row.customOutcomes))
  let start: Date | null | undefined = body.scheduledStart === undefined ? undefined : body.scheduledStart ? new Date(body.scheduledStart) : null
  let minutes = body.meetingMinutes
  // The Outlook meeting: undefined leaves it as it is. A demo planned from an activity keeps that activity's meeting.
  let eventId: string | null | undefined
  let dropBlock: string | null = null
  if (!hasActivity && body.outlookEventId !== undefined) {
    const current = row.outlookBlock ? null : row.outlookEventId
    if (body.outlookEventId) {
      const picked = await pickedMeeting(req.user!.id, body.outlookEventId, body.scheduledStart ?? row.scheduledStart?.toISOString(), row.id)
      if (picked === 'missing') {
        // The meeting the demo already has may have left the calendar's window: it is kept as it is.
        if (body.outlookEventId !== current) { res.status(400).json(meetingUnavailable); return }
      } else if ('taken' in picked) {
        res.status(409).json({ data: null, error: 'errors.demos.meeting_has_demo', meta: { demoId: picked.taken } }); return
      } else {
        start = picked.meeting.start
        minutes = meetingMinutesBetween(picked.meeting.start, picked.meeting.end)
        if (body.outlookEventId !== current) {
          eventId = picked.meeting.id
          // A picked meeting replaces the block ImpactIQ made.
          if (row.outlookBlock) dropBlock = row.outlookEventId
        }
      }
    } else if (current) eventId = null
  }
  const nextStart = start === undefined ? row.scheduledStart : start
  const nextMinutes = minutes === undefined ? row.meetingMinutes : minutes
  const onMeeting = eventId !== undefined ? eventId !== null : !!row.outlookEventId && !row.outlookBlock
  // The block: kept unless it is turned off, a meeting was picked, or the demo lost its time or length.
  // Once an activity is logged from the block, the event is that activity's: the demo leaves it alone.
  const hadBlock = row.outlookBlock && !!row.outlookEventId && !hasActivity && !dropBlock
  const wantsBlock = !hasActivity && !onMeeting && (body.calendarBlock ?? hadBlock) && !!nextStart && nextMinutes !== null
  if (hadBlock && !wantsBlock) dropBlock = row.outlookEventId
  const nextRoles = body.roles === undefined ? undefined : cleanDemoRoles(body.roles)
  // Presenters are checked against the products and people the demo will have after this change.
  let nextPresenters: ReturnType<typeof cleanPresenters> | undefined
  if (body.presenters !== undefined) {
    const productIdsAfter = nextProducts ?? (await db.select({ productId: demoProducts.productId }).from(demoProducts).where(eq(demoProducts.demoId, row.id))).map((p) => p.productId)
    nextPresenters = cleanPresenters(body.presenters, productIdsAfter, {
      internal: cleanInternalPeople(body.internalPeople ?? row.internalPeople),
      partner: cleanPartnerPeople(body.partnerPeople ?? row.partnerPeople),
    })
  }
  const changes = definedEntries({
    title: body.title,
    dealName: body.dealName === undefined ? undefined : body.dealName || null,
    noDeal: body.noDeal,
    meetingMinutes: minutes,
    scheduledStart: start,
    outlookEventId: dropBlock && eventId === undefined ? null : eventId,
    outlookBlock: dropBlock || eventId !== undefined ? false : undefined,
    painId: painLabel === undefined ? undefined : body.painId,
    painLabel,
    roles: nextRoles,
    // Names follow the roles: a role taken off the demo takes its names with it.
    customerPeople: body.customerPeople === undefined && nextRoles === undefined ? undefined : cleanCustomerPeople(body.customerPeople ?? row.customerPeople, nextRoles ?? row.roles),
    internalPeople: body.internalPeople === undefined ? undefined : cleanInternalPeople(body.internalPeople),
    partnerPeople: body.partnerPeople === undefined ? undefined : cleanPartnerPeople(body.partnerPeople),
    expectedOutcomes: outcomes,
    expectedOutcomeOther: keepsOther ? body.expectedOutcomeOther : '',
    customOutcomes,
    notes: body.notes,
    templateId: body.templateId === undefined ? undefined : template?.id ?? null,
    templateName: body.templateId === undefined ? undefined : template?.name ?? null,
    subtypeId: subtype === undefined ? undefined : subtype?.id ?? null,
    subtypeName: subtype === undefined ? undefined : subtype?.name ?? null,
    discoveryAnswers: answers,
    discoveryAdded: body.discoveryAdded === undefined ? undefined : cleanDiscoveryAdded(body.discoveryAdded),
    script: body.script === undefined ? undefined : cleanDemoScript(body.script),
    discoveryQuestions: questionTexts,
  })
  // The CRM record picked on the form; a demo whose activity has a record keeps reading that one.
  const crmChange = body.crmLink === undefined || activityRecordType ? {} : {
    ...crmColumns(body.crmLink),
    // v1.549.0: another record is a new record; the nightly check flags it again if it is gone too.
    ...((body.crmLink?.id ?? null) !== row.crmWhatId ? { crmWhatDeleted: false } : {}),
    ...((body.crmLink?.type === 'Opportunity' ? body.crmLink.accountId : null) !== row.crmAccountId ? { crmAccountDeleted: false } : {}),
  }
  let updated = await db.transaction(async (tx) => {
    // definedEntries drops undefined only, so a null (presenters never chosen) is kept by this spread.
    const presenterChange = nextPresenters === undefined ? {} : { presenters: nextPresenters }
    const [next] = await tx.update(demos).set({ ...changes, ...crmChange, ...presenterChange, ...(link?.set ?? {}), updatedAt: new Date() }).where(eq(demos.id, row.id)).returning()
    if (nextProducts) {
      await tx.delete(demoProducts).where(eq(demoProducts.demoId, row.id))
      await tx.insert(demoProducts).values(nextProducts.map((productId, position) => ({ demoId: row.id, productId, position })))
    }
    if (attach) {
      await tx.delete(demoNotes).where(eq(demoNotes.demoId, row.id))
      if (attach.length > 0) await tx.insert(demoNotes).values(attach.map((noteId, position) => ({ demoId: row.id, noteId, position })))
    }
    return next!
  })
  // The calendar is written after the demo is saved, so a calendar that can't be written never loses the change.
  let calendar: DemoCalendarResult | undefined
  if (dropBlock) calendar = (await removeDemoCalendarBlock(req.user!.id, dropBlock)) ? 'removed' : 'failed'
  if (wantsBlock && nextStart && nextMinutes !== null) {
    const moved = updated.title !== row.title || nextStart.getTime() !== row.scheduledStart?.getTime() || nextMinutes !== row.meetingMinutes
    if (!hadBlock && !(await demoCalendarMeta(req.user!.id, true)).canWrite) calendar = 'reconnect'
    else if (!hadBlock || moved) {
      const block = await saveDemoCalendarBlock({ userId: req.user!.id, title: updated.title, start: nextStart, minutes: nextMinutes, eventId: hadBlock ? row.outlookEventId : null })
      calendar = block.result
      if (block.result === 'created' && block.eventId) {
        const [next] = await db.update(demos).set({ outlookEventId: block.eventId, outlookBlock: true }).where(eq(demos.id, row.id)).returning()
        updated = next!
      }
    }
  }
  // A newly linked activity gets the demo's people, as when a demo is planned from one.
  if (updated.activityId && (link || body.customerPeople !== undefined || body.internalPeople !== undefined || body.partnerPeople !== undefined)) {
    await addPeopleToActivity(updated.activityId, [...cleanCustomerPeople(updated.customerPeople, updated.roles), ...cleanPartnerPeople(updated.partnerPeople), ...cleanInternalPeople(updated.internalPeople)])
  }
  const [summary] = await summarize([updated], req.user!.id)
  res.json({ data: summary, error: null, meta: calendar ? { calendar } : {} })
})

// DELETE /api/demos/:id — the owner removes a demo they planned.
demosRouter.delete('/:id', async (req, res) => {
  const row = await readableDemo(req, res)
  if (!row) return
  if (row.userId !== req.user!.id) { res.status(403).json(forbidden); return }
  await db.delete(demos).where(eq(demos.id, row.id))
  // The block ImpactIQ made for the demo goes with it; a meeting the presenter picked is never touched.
  // Not once an activity was logged from it: the event is that activity's then.
  const calendar: DemoCalendarResult | undefined = row.outlookBlock && row.outlookEventId && !row.activityId
    ? (await removeDemoCalendarBlock(req.user!.id, row.outlookEventId)) ? 'removed' : 'failed'
    : undefined
  res.json({ data: { id: row.id }, error: null, meta: calendar ? { calendar } : {} })
})
