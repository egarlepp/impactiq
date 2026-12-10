// A planned demo (the Demos page, docs/demos.md phase 3): who it is for, the
// products it covers, how long the meeting is, who is on the call, the pain it
// is aimed at and what the presenter expects it to lead to. The plan (which
// steps fit the meeting) is built by demoPlan.ts from the products' current
// steps each time the demo is opened; it is never stored.
import type { CutReason, PlanStepInput } from './demoPlan.js'
import type { DemoCompetitorCard, DemoCustomOutcome, DemoDiscoveryQuestion, DemoObjection, DemoOutcome, DemoPain, DemoRole } from './demoContent.js'
import type { DemoStep } from './demoSteps.js'
import type { DemoPlanUseCase } from './demoUseCases.js'
import type { DemoScriptItem, DemoScriptUseCase } from './demoScript.js'
import type { DemoAutoEndReason } from './demoRun.js'
import type { DemoDisposition, DemoFollowUp, DemoReviewPick } from './demoReview.js'
import type { DemoPerson, DemoPresenter } from './demoPeople.js'
import type { DemoActivityDetails, DemoCrmLink } from './demoPlanPage.js'

export const DEMO_STATUSES = ['planned', 'in_progress', 'completed', 'abandoned'] as const
export type DemoStatus = (typeof DEMO_STATUSES)[number]

/**
 * What the presenter expects the demo to lead to. Stored as these keys; the
 * wording is in the locale files (demos.outcome.<key>). "other" comes with the
 * presenter's own words.
 */
export const EXPECTED_OUTCOME_KEYS = [
  'evaluation',
  'decision',
  'another_demo',
  'deep_dive',
  'security_review',
  'proposal',
  'executive_briefing',
  'shortlist',
  'expansion',
  'education',
  'other',
] as const
export type ExpectedOutcomeKey = (typeof EXPECTED_OUTCOME_KEYS)[number]

export function isExpectedOutcomeKey(v: unknown): v is ExpectedOutcomeKey {
  return typeof v === 'string' && (EXPECTED_OUTCOME_KEYS as readonly string[]).includes(v)
}

export const DEMO_TITLE_MAX = 200
export const DEMO_NOTES_MAX = 5000
export const DEMO_OUTCOME_OTHER_MAX = 200
/** The most roles one demo can list as being on the call. */
export const DEMO_ROLES_PER_DEMO_MAX = 30
/** The most My Notes notes one demo can have attached. */
export const DEMO_ATTACHED_NOTES_MAX = 20
/** The most of a person's notes the attach picker lists (newest first). */
export const DEMO_NOTE_CHOICES_MAX = 200
/** How much of a note the attach picker shows. */
export const DEMO_NOTE_SNIPPET_MAX = 240
/** The most demos one list request returns. */
export const DEMO_LIST_MAX = 200
/** The most activities offered when linking a demo whose activity was deleted (v1.542.0). */
export const DEMO_ACTIVITY_CANDIDATES_MAX = 50

export interface DemoProductRef {
  id: string
  name: string
  icon: string | null
  iconColor: string | null
}

export interface DemoSummary {
  id: string
  title: string
  status: DemoStatus
  ownerId: string
  ownerName: string
  /** True when the caller planned this demo; only the owner can change or delete it. */
  isOwner: boolean
  teamId: string
  /** The activity the demo was planned from, if any. */
  activityId: string | null
  /**
   * The Outlook meeting the demo is on, or null. `block` is true when ImpactIQ
   * made it as a block on the owner's calendar. The id is sent only to the
   * owner, for a meeting they picked, so the form can keep it; it is never shown.
   */
  meeting: { id: string | null; block: boolean } | null
  scheduledStart: string | null
  meetingMinutes: number | null
  /** The products the demo covers, in the order chosen. A product deleted since is gone from the list. */
  products: DemoProductRef[]
  painId: string | null
  painLabel: string | null
  roles: string[]
  /** The named people for those roles, and the people the presenter added to our side (src/shared/demoPeople.ts). */
  customerPeople: DemoPerson[]
  internalPeople: DemoPerson[]
  /** v1.534.0: partners on the call (people from an outside company that is not the customer). */
  partnerPeople: DemoPerson[]
  /** Who presents each product; null until chosen, which means the owner presents every product. */
  presenters: DemoPresenter[] | null
  expectedOutcomes: ExpectedOutcomeKey[]
  expectedOutcomeOther: string
  /** Outcomes picked from Playbooks → Outcomes (v1.537.0), kept with their wording. */
  customOutcomes: DemoCustomOutcome[]
  notes: string
  /** What came of the demo (v1.582.0, src/shared/demoReview.ts); null until reviewed. */
  disposition: DemoDisposition | null
  assessment: DemoReviewPick | null
  sentiment: DemoReviewPick | null
  nextStep: DemoReviewPick | null
  outcomeSummary: string
  followUps: DemoFollowUp[]
  reviewedAt: string | null
  /** The Demo Template the plan was started from, by name; null when none was used. */
  templateName: string | null
  /** The Subtype picked on Plan a Demo, with its name as it was then. */
  subtypeId: string | null
  subtypeName: string | null
  /** The Subtype shown is the linked activity's, which is where it is changed. */
  subtypeFromActivity: boolean
  /** The linked activity's logged effort, when the demo was planned from one. */
  effortHours: number | null
  /** The Opportunity (or other record) and Account on the linked activity, or the record picked on the form. */
  crm: DemoCrmContext | null
  /** The CRM record picked on Plan a Demo for a demo with no activity, with its id. Owner only; null otherwise. */
  crmLink: DemoCrmLink | null
  /** v1.576.0: the deal typed on Plan a Demo when no CRM Opportunity is linked; null when none was typed. */
  dealName: string | null
  /** v1.576.0: the presenter marked the demo "No deal yet" (an early prospect, a partner demo, a practice run). */
  noDeal: boolean
  /** The activity the demo was planned from was deleted and no other is linked yet (v1.542.0); null otherwise. */
  deletedActivity: DemoDeletedActivity | null
  /** Quick discovery: question id → the answer picked (src/shared/demoPlanPage.ts). */
  discoveryAnswers: Record<string, string>
  /** Unapproved questions the owner added to this demo's Quick discovery (ids). */
  discoveryAdded: string[]
  /** The use cases picked for this demo, in order (v1.570.0, src/shared/demoScript.ts); empty when none were picked. */
  script: DemoScriptItem[]
  /** The text of every answered question, kept so an answer still reads after its question is deleted. */
  discoveryQuestions: Record<string, string>
  /** The ACV of the Opportunity on the linked activity; null when there is none. */
  pipeline: DemoPipeline | null
  /** When the presenter started running the demo and when they ended it (src/shared/demoRun.ts). */
  runStartedAt: string | null
  runEndedAt: string | null
  /** While paused, when the pause began; and the seconds of pauses already over (v1.551.0). */
  runPausedAt: string | null
  runPausedSeconds: number
  /** The run was ended by the app, not by the presenter (v1.558.0), and which limit did it (v1.565.0). */
  runAutoEnded: boolean
  runAutoEndReason: DemoAutoEndReason | null
  /** After an automatic end, the seconds counted as presented (at most the meeting's length, v1.565.0). */
  runPresentedSeconds: number | null
  /** When the owner last added the wrap-up to the linked activity (src/shared/demoWrapup.ts). */
  wrappedUpAt: string | null
  createdAt: string
  updatedAt: string
}

/** What the linked activity says the demo is for. Names only; ids stay on the activity. */
export interface DemoCrmContext {
  whatType: string | null
  whatName: string | null
  accountName: string | null
  /** The Rep: the owner of the Opportunity (or Deal), as the CRM last gave it. */
  repName: string | null
  /** The Opportunity's (or Deal's) stage and forecast category, as the CRM last gave them. Null for other records. */
  salesStage: string | null
  forecastCategory: string | null
  amount: number | null
  /** yyyy-MM-dd */
  closeDate: string | null
  /** Where these came from: the linked activity (refreshed nightly) or the record picked on the form. */
  source: 'activity' | 'demo'
}

/**
 * The linked activity's Opportunity ACV and where the deal stands: Influenced Pipeline while open, Impacted ACV once
 * won, lost beside it. Null for a Cancelled or Duplicate deal (src/shared/stageOutcomes.ts), which counts nowhere.
 */
export interface DemoPipeline {
  acv: number
  /** Same for every demo on the same Opportunity, so its ACV is counted once. Not the CRM id. */
  key: string
  /**
   * Where the Opportunity (or Deal) stands: what its stage counts as on Admin → Sales Stages, else the CRM's own
   * closed and won flags as last refreshed. Cancelled and Duplicate deals have no pipeline at all.
   */
  stage: DemoPipelineStage
  /** The Opportunity's close date (yyyy-MM-dd) as the CRM last gave it; null when unknown. */
  closeDate: string | null
}

export type DemoPipelineStage = 'open' | 'won' | 'lost'

/** The Project (evaluation) on the linked activity, as last refreshed from the CRM. */
export interface DemoProjectRef {
  name: string
  status: string | null
  stage: string | null
  type: string | null
  startDate: string | null
  endDate: string | null
}

/**
 * A demo's deleted activity (v1.542.0). The demo keeps the activity's Account and Opportunity as its own record.
 * The title goes only to the owner and is null for a private meeting.
 */
export interface DemoDeletedActivity {
  title: string | null
  start: string | null
  deletedAt: string
}

/** One of the owner's activities that a demo with a deleted activity can be linked to (v1.542.0). */
export interface DemoActivityCandidate {
  id: string
  /** Null for a private meeting. */
  title: string | null
  start: string
  typeName: string | null
  typeColor: string | null
  status: 'draft' | 'submitted'
  crmName: string | null
  accountName: string | null
  /** On the same Opportunity (or Account) the demo keeps. */
  sameRecord: boolean
}

/** The activity a demo was planned from. A private meeting's name is never sent. */
export interface DemoActivityRef {
  id: string
  title: string | null
  start: string
  effortHours: number
  status: 'draft' | 'submitted'
}

/** One activity in a demo's History. A private meeting's name is never sent. */
export interface DemoHistoryActivity {
  id: string
  title: string | null
  typeName: string
  typeIcon: string | null
  typeColor: string | null
  start: string
  effortHours: number
  ownerName: string
  /** True when the activity is the caller's own, so it can be opened in the weekly view. */
  isOwner: boolean
  /** The demo planned from this activity, when the caller can see it. */
  demoId: string | null
  /** The activity this demo was planned from. */
  isCurrent: boolean
}

/** The activities on one Opportunity, or the ones linked straight to the Account. Names only; ids stay on the activity. */
export interface DemoHistoryGroup {
  kind: 'opportunity' | 'account'
  name: string | null
  /** The Opportunity's stage as last refreshed from the CRM. */
  stage: string | null
  /** The group this demo's own activity is in. */
  isCurrent: boolean
  hours: number
  activities: DemoHistoryActivity[]
}

/**
 * The activities ImpactIQ knows for the Opportunity this demo is for and for
 * the rest of its Account, grouped by Opportunity. Only activities the caller
 * may read (submitted ones in teams they can see, and their own).
 */
export interface DemoHistory {
  opportunity: { name: string } | null
  account: { name: string } | null
  groups: DemoHistoryGroup[]
}

/** The most activities one History request returns (newest first). */
export const DEMO_HISTORY_MAX = 500

/**
 * One of the presenter's My Notes notes, as the attach picker lists it and as
 * a demo shows it. A note sits on an activity; a private meeting's name is
 * left out (activityTitle null), as everywhere else.
 */
export interface DemoNoteRef {
  id: string
  activityId: string
  activityTitle: string | null
  activityIsPrivateMeeting: boolean
  activityDate: string | null
  /** The note is marked private in My Notes: on a demo only its author and App Admins see it. */
  isPrivate: boolean
  /** The whole note on a demo; its first part in the attach picker. */
  body: string
}

/** What Plan a Demo starts from when it is opened from an activity. */
export interface DemoActivityLink {
  activityId: string
  teamId: string
  title: string
  scheduledStart: string
  meetingMinutes: number
  /** The activity's own Subtype, which a demo planned from it starts with. */
  subtypeId: string | null
  /** The demo already planned from this activity, if any. */
  demoId: string | null
  /** Everything the left column of Plan a Demo shows about the activity. */
  details: DemoActivityDetails
}

/**
 * The demo button on an activity of a demo type: "plan" until an hour before
 * it starts, "start" from then until it ends, and after that "review" when a
 * demo was planned from it or "log" when none was.
 */
export type DemoActivityAction = 'plan' | 'start' | 'review' | 'log'

export function demoActivityAction(start: string | Date, end: string | Date, hasDemo: boolean, now: Date = new Date()): DemoActivityAction {
  const s = start instanceof Date ? start.getTime() : Date.parse(start)
  const e = end instanceof Date ? end.getTime() : Date.parse(end)
  if (Number.isNaN(s)) return 'plan'
  const minutes = Number.isNaN(e) || e <= s ? null : (e - s) / 60_000
  const phase = demoPhase(new Date(s), minutes, now)
  return phase === 'review' ? (hasDemo ? 'review' : 'log') : phase
}

/** A product that can be picked when planning, with what the plan builder needs of its steps. */
export interface DemoProductOption extends DemoProductRef {
  tagline: string
  family: string | null
  moduleLabel: string | null
  steps: PlanStepInput[]
}

/** Everything the Plan a Demo form offers for one team. */
/** A Subtype of one of the team's demo types, as Plan a Demo offers it. */
export interface DemoSubtypeOption {
  id: string
  name: string
  typeId: string
  typeName: string
}

export const DEMO_SUBTYPE_NAME_MAX = 200

/** The team's Subtype of that name, whatever its case; null when it has none. */
export function demoSubtypeByName<T extends Pick<DemoSubtypeOption, 'name'>>(subtypes: readonly T[], name: string | null | undefined): T | null {
  const wanted = name?.trim().toLowerCase()
  if (!wanted) return null
  return subtypes.find((s) => s.name.trim().toLowerCase() === wanted) ?? null
}

/** Subtypes under their demo type, in the order given. One group when the team has one demo type. */
export function groupDemoSubtypes<T extends Pick<DemoSubtypeOption, 'typeId' | 'typeName'>>(subtypes: readonly T[]): { typeId: string; typeName: string; subtypes: T[] }[] {
  const groups: { typeId: string; typeName: string; subtypes: T[] }[] = []
  for (const s of subtypes) {
    const group = groups.find((g) => g.typeId === s.typeId)
    if (group) group.subtypes.push(s)
    else groups.push({ typeId: s.typeId, typeName: s.typeName, subtypes: [s] })
  }
  return groups
}

export interface DemoPlanningOptions {
  products: DemoProductOption[]
  roles: DemoRole[]
  pains: DemoPain[]
  /** Outcomes added in Playbooks → Outcomes (v1.537.0), unapproved ones included with `approval`. */
  outcomes: DemoOutcome[]
  /** Subtypes of the team's demo types; empty when the team has none or has Subtypes turned off. */
  subtypes: DemoSubtypeOption[]
  /**
   * Quick discovery: the published products' questions, in product then position order. Unapproved ones are
   * included with `approval.approved` false: the form lists them under Add a Question, never in a demo by default.
   */
  discovery: DemoDiscoveryQuestion[]
  /** The approved steps of the use cases kept for All products (v1.585.0): in every plan, ahead of the products' own. */
  sharedSteps: PlanStepInput[]
  /** The approved use cases of the products' steps (v1.567.0), for the Run Timeline's groups. */
  useCases: DemoPlanUseCase[]
  /** The same use cases with what they serve and their script (v1.570.0), for the script builder. */
  scriptUseCases: DemoScriptUseCase[]
  /** Email domains counted as ours (Admin's Outlook internal domains, else the caller's own), to sort a meeting's invitees. */
  internalDomains: string[]
  /** The person planning (v1.534.0): Presenters calls them "You" and starts them on every product when they are on the call. */
  you: { name: string; email: string | null }
}

/** One demo with its plan and the content a presenter prepares from (the run sheet). */
export interface DemoDetail extends DemoSummary {
  plan: {
    steps: DemoStep[]
    cut: { step: DemoStep; reason: CutReason }[]
    /** Whether the plan follows the presenter's script (v1.571.0). */
    scripted: boolean
    meetingMinutes: number | null
    reserveMinutes: number
    budgetMinutes: number | null
    plannedMinutes: number
  }
  /** The approved use cases the plan's steps (kept or cut) belong to (v1.567.0). */
  useCases: DemoPlanUseCase[]
  discovery: DemoDiscoveryQuestion[]
  objections: DemoObjection[]
  competitors: DemoCompetitorCard[]
  /** My Notes notes attached as prep material, in the order attached. Private ones only for their author and App Admins. */
  attachedNotes: DemoNoteRef[]
  /** The profiles of the approved Demo Personas the demo lists (v1.540.0), in its order; personas with no profile are left out. */
  personas: DemoRole[]
  /** Each product's closing question, for products that have one. */
  closingQuestions: { productId: string; productName: string; question: string }[]
  /** The activity the demo was planned from, for readers who may see that activity's team. */
  activity: DemoActivityRef | null
  project: DemoProjectRef | null
}

/** Trims role labels and drops blanks and repeats (case-insensitive), keeping the first spelling. */
export function cleanDemoRoles(list: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const s = raw.trim()
    const key = s.toLowerCase()
    if (!s || seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}

/** The outcome keys in list order, each once, unknown ones dropped. */
export function cleanExpectedOutcomes(list: readonly unknown[]): ExpectedOutcomeKey[] {
  return EXPECTED_OUTCOME_KEYS.filter((k) => list.includes(k))
}

/**
 * What the button on a demo says, from its meeting time (decided 2026-11-30):
 * "plan" until an hour before the start, "start" from then until the meeting
 * ends, "review" after. A demo with no meeting time is always "plan".
 */
export type DemoPhase = 'plan' | 'start' | 'review'
export const DEMO_START_WINDOW_MINUTES = 60

export function demoPhase(scheduledStart: string | Date | null, meetingMinutes: number | null, now: Date = new Date()): DemoPhase {
  if (!scheduledStart) return 'plan'
  const start = scheduledStart instanceof Date ? scheduledStart.getTime() : Date.parse(scheduledStart)
  if (Number.isNaN(start)) return 'plan'
  const end = start + (meetingMinutes ?? 60) * 60_000
  if (now.getTime() >= end) return 'review'
  return now.getTime() >= start - DEMO_START_WINDOW_MINUTES * 60_000 ? 'start' : 'plan'
}

/**
 * v1.576.0: the company and deal typed on Plan a Demo, for a demo with no CRM record of that kind: the company is
 * the demo's title, shown only when a deal was typed or marked "No deal yet". Null where the CRM gives them.
 */
// v1.578.0: every demo names its deal (the server refuses a save without one): a CRM Opportunity (the linked
// activity's record, else the demo's own), a typed deal name, or "No deal yet".
export function demoHasDeal(d: { recordType: string | null | undefined; dealName: string | null | undefined; noDeal: boolean | null | undefined }): boolean {
  return d.recordType === 'Opportunity' || !!d.dealName?.trim() || !!d.noDeal
}

export function typedDemoDeal(demo: Pick<DemoSummary, 'title' | 'crm' | 'dealName' | 'noDeal'>): { company: string | null; deal: string | null; noDeal: boolean } | null {
  const crm = demo.crm
  const hasDeal = !!crm?.whatName && crm.whatType !== 'Account'
  const hasCompany = !!crm && (!!crm.accountName || crm.whatType === 'Account')
  if (hasDeal || (!demo.dealName && !demo.noDeal)) return null
  return { company: hasCompany ? null : demo.title, deal: demo.noDeal ? null : demo.dealName, noDeal: demo.noDeal }
}
