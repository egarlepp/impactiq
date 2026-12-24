import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, activityNotes, demoCompetitorCards, demoDiscoveryQuestions, demoTranscripts, demoReviewChoices, demoNotes, demoOutcomeProducts, demoOutcomes, demoPains, demoProducts, demos, demoSteps, demoTemplateProducts, demoTemplates, demoUseCases, products, teamActivityTypes, teamActivityTypeSubtypes } from '../../../../drizzle/schema.js'
import { buildDemoPlan, MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from '../../../shared/demoPlan.js'
import type { DemoScriptItem } from '../../../shared/demoScript.js'
import { DEMO_AUTO_END_PAUSE_HOURS, DEMO_DEFAULT_MEETING_MINUTES, formatRunClock, summarizeRun, type DemoRunEvent, type DemoRunState } from '../../../shared/demoRun.js'
import { applyWrapupToNotes, buildWrapupText } from '../../../shared/demoWrapup.js'
import type { ExpectedOutcomeKey } from '../../../shared/demoRecord.js'
import type { DemoBriefContent } from '../../../shared/demoBrief.js'
import type { DemoDisposition, DemoFollowUp, DemoReviewPick } from '../../../shared/demoReview.js'
import type { DemoPresenter } from '../../../shared/demoPeople.js'
import { BASE_REVIEW_CHOICES, type ReviewChoiceKind } from '../../../shared/demoReviewChoices.js'
import { toPick } from '../demos/reviewChoices.js'
import { stepsOfferedFor } from '../playbooks/useCases.js'

// The activities table under another name: seedDemoRecords takes the sample activities as `activities`.
const activityRows = activities

// Sample planned demos for Demo Data (v1.493.0), so the Demos page and the
// demo button on activities have something to show. Every demo belongs to the
// demo team, so it goes with the team on Remove. Each plans one or two of the
// demo products that carry sample demo content (demoContentFixtures.ts).

interface DemoRecordFixture {
  /** Demo products by name without the prefix. */
  products: string[]
  pain: string | null
  roles: string[]
  /** Invented names for some of the roles ([name, role]) and for people added to our side. */
  customer?: [string, string][]
  internal?: [string, string][]
  /** v1.534.0: partners on the call, [name, role]. */
  partner?: [string, string][]
  outcomes: ExpectedOutcomeKey[]
  audience: string
  notes: string
  /** A sample prep brief, as the AI Assistant would write it (src/shared/demoBrief.ts). Shown on the upcoming demos. */
  brief: DemoBriefContent
  /** v1.585.0: a product someone from our side presents ([product, name from `internal`]); the owner presents the rest. */
  presenter?: [string, string]
}

/** Used in turn for the demos planned from past activities and the upcoming ones. */
export const DEMO_RECORD_FIXTURES: DemoRecordFixture[] = [
  {
    products: ['Core Platform'], pain: 'No clear owner for requests', audience: 'operations team',
    roles: ['Operations Manager', 'Business Analyst'], outcomes: ['evaluation'],
    customer: [['Morgan Hale', 'Operations Manager'], ['Priya Nair', 'Business Analyst']], internal: [['Robin Vale', 'Product Specialist']],
    partner: [['Lena Ortiz', 'Reseller account manager']],
    notes: 'They route requests by email today. Keep it on intake and ownership; skip reporting unless asked.',
    brief: {
      summary: 'The operations team routes requests by email and nobody clearly owns them. This demo has to show intake and ownership in Core Platform well enough for them to agree to an evaluation.',
      focus: ['Start from one request arriving and show who owns it at every point.', 'Let Morgan Hale see the manager\'s view of open requests, since ownership is the stated pain.', 'Keep reporting out unless they ask for it, as the notes say.'],
      watch: ['Priya Nair may ask how their current email routing is moved over; the plan has no step for it.'],
      questions: ['How many requests arrive in a normal week, and through which mailboxes?', 'Who decides today when a request has no obvious owner?', 'What would an evaluation have to prove for you to go ahead?'],
    },
  },
  {
    products: ['Analytics'], pain: 'Monthly reporting is built by hand', audience: 'finance and operations',
    roles: ['VP Operations', 'Business Analyst'], outcomes: ['deep_dive', 'proposal'],
    customer: [['Elena Costa', 'VP Operations']],
    notes: 'Their month-end pack takes four days. Bring a board with their own measures if the sample data allows.',
    brief: {
      summary: 'Their month-end pack takes four days and is built by hand. The demo should show one board in Analytics replacing part of that pack, and lead to a deeper session and a proposal.',
      focus: ['Open on a finished board, then show how it is built.', 'Use their own measures if the sample data allows, as the notes say.', 'Show the export, because the pack is still sent as a document.'],
      watch: ['Finance is in the audience but only the VP Operations is named: check who else joins.', 'A board with sample measures may not convince finance.'],
      questions: ['Which part of the month-end pack takes the longest?', 'Who reads the pack, and what do they do with it?', 'Which measures would you want on the first board?'],
    },
  },
  {
    products: ['Security Add-on', 'Core Platform'], pain: 'Audit findings on access reviews', audience: 'security team',
    roles: ['Security Lead', 'Compliance Officer', 'IT Director'], outcomes: ['security_review'],
    customer: [['Tomas Brandt', 'Security Lead'], ['Aiko Mori', 'Compliance Officer'], ['Lena Voss', 'Compliance Officer']], internal: [['Sam Okoro', 'Security Architect']],
    presenter: ['Security Add-on', 'Sam Okoro'],
    notes: 'An audit is due next quarter. Lead with access reviews and the leaver flow.',
    brief: {
      summary: 'An audit is due next quarter and earlier audits found gaps in access reviews. The security team wants to see how Security Add-on and Core Platform close them, and expects a security review to follow.',
      focus: ['Lead with an access review from start to sign-off.', 'Show the leaver flow end to end, including what the audit trail records.', 'Give the two compliance officers the evidence view, since they answer to the auditor.'],
      watch: ['Three roles with different concerns in one meeting: agree at the start what each needs to see.', 'Sam Okoro joins from our side: decide beforehand who takes the architecture questions.'],
      questions: ['Which audit findings have to be closed before next quarter?', 'How are access reviews done today, and how long does one take?', 'What will the security review ask for after this demo?'],
    },
  },
  {
    products: ['Integrations Hub'], pain: 'The same data is typed into several systems', audience: 'IT team',
    roles: ['Integration Developer', 'System Administrator'], outcomes: ['evaluation', 'another_demo'],
    notes: 'Two systems matter to them: the ERP and the ticketing tool. Show one sync end to end.',
    brief: {
      summary: 'The same data is typed into several systems. For the IT team two systems matter, the ERP and the ticketing tool, and one sync shown end to end is what should earn an evaluation or a second demo.',
      focus: ['Show one record changing in one system and arriving in the other.', 'Show what happens when a sync fails, and where an administrator sees it.', 'Keep to the two systems they named.'],
      watch: ['No names are on the plan yet: find out who the Integration Developer is.', 'They may ask about systems beyond the two in the notes.'],
      questions: ['Which records are typed twice today, and by whom?', 'Which system should be the source of truth for each?', 'Who would run the evaluation on your side?'],
    },
  },
  {
    products: ['Core Platform', 'Analytics'], pain: 'Too many tools that do not talk to each other', audience: 'executive briefing',
    roles: ['Chief Operating Officer', 'Chief Information Officer'], outcomes: ['executive_briefing', 'decision'],
    notes: 'Thirty minutes of attention at most. Open with the outcome, one workflow, one board, then stop.',
    brief: {
      summary: 'An executive briefing for the COO and CIO, whose problem is too many tools that do not talk to each other. There are thirty minutes of attention at most, and the aim is a decision.',
      focus: ['Open with the outcome, not the product.', 'Show one workflow in Core Platform and one board in Analytics, then stop.', 'Leave time for the decision conversation.'],
      watch: ['Two products in a short meeting: steps may have been left out for time, so check the plan.', 'No names are on the plan for either executive.'],
      questions: ['Which of today\'s tools would you retire first?', 'What does a decision depend on, and who else is part of it?'],
    },
  },
  {
    products: ['Security Add-on'], pain: 'Leavers keep access for too long', audience: 'IT and HR',
    roles: ['IT Director', 'System Administrator'], outcomes: ['shortlist'],
    notes: 'They are comparing two vendors. Be ready for the pricing question.',
    brief: {
      summary: 'IT and HR want leavers to lose access on time. They are comparing two vendors and this demo is for the shortlist, so expect direct comparisons.',
      focus: ['Show a leaver losing access across systems in one flow.', 'Show how HR starts the flow without IT.', 'Make the difference from doing this by hand concrete: time and missed accounts.'],
      watch: ['The pricing question will come, as the notes say.', 'HR is in the title of the meeting but not among the listed roles.'],
      questions: ['How long does a leaver keep access today, on average?', 'What is the other vendor being judged on?', 'Who signs off the shortlist?'],
    },
  },
]

export interface DemoReviewFixture {
  disposition: DemoDisposition
  /** Base After The Demo items by key (src/shared/demoReviewChoices.ts); none for a No-Show or a Cancelled demo. */
  assessment: string | null
  /** v1.585.0: an assessment written in on the review, by its label: a User Created item (demoContentFixtures.ts). */
  assessmentLabel?: string
  sentiment: string | null
  nextStep: string | null
  /** The review in English for the sample wrap-up text, as demoReviewLine() writes it. */
  line: string
  nextStepText: string
  summary: string
  /** Follow-ups, with how many days after the demo each is due, and the Follow-Ups item they came from. */
  followUps: { text: string; done: boolean; dueInDays: number | null; key?: string }[]
}

/**
 * What came of the reviewed sample demos (v1.495.0; v1.582.0 disposition and picks), used in
 * turn. Each person's newest past demo is left without one, so it shows as Needs review.
 * v1.585.0: ordered so even a small Demo Data set shows every disposition early, and between
 * them every Assessment and Sentiment category, plus one assessment written in on the review.
 */
export const DEMO_REVIEW_FIXTURES: DemoReviewFixture[] = [
  {
    disposition: 'completed', assessment: 'strong_fit', sentiment: 'champion_engaged', nextStep: 'deep_dive_demo',
    line: 'Completed · Strong Fit · Champion Engaged', nextStepText: 'Deep Dive Demo',
    summary: 'The intake and ownership flow matched how they want to work. They asked how approvals are delegated during leave, and whether reports can be scheduled.',
    followUps: [
      { text: 'Send the recording and the run sheet', done: true, dueInDays: 1, key: 'send_recording' },
      { text: 'Answer the delegation question in writing', done: true, dueInDays: 2 },
      { text: 'Book the technical deep dive', done: false, dueInDays: 7 },
    ],
  },
  {
    disposition: 'no_show', assessment: null, sentiment: null, nextStep: 'reschedule',
    line: 'No-Show', nextStepText: 'Reschedule',
    summary: 'Nobody from their side joined. Their coordinator answered an hour later asking for a new time.',
    followUps: [
      { text: 'Send three new times', done: true, dueInDays: 0 },
    ],
  },
  {
    disposition: 'completed', assessment: 'gap_identified', sentiment: 'skeptical', nextStep: 'stalled',
    line: 'Completed · Gap Identified · Skeptical', nextStepText: 'Stalled',
    summary: 'They expected a hosted option in their own region, which changed what they wanted to see. Most of the planned steps did not apply.',
    followUps: [
      { text: 'Confirm regional hosting options', done: false, dueInDays: 3 },
    ],
  },
  {
    disposition: 'cancelled', assessment: null, sentiment: null, nextStep: 'reschedule',
    line: 'Cancelled', nextStepText: 'Reschedule',
    summary: 'Their security lead was pulled into an incident, and their coordinator cancelled on the morning of the call.',
    followUps: [
      { text: 'Offer two new times next week', done: false, dueInDays: 2 },
    ],
  },
  {
    disposition: 'completed', assessment: null, assessmentLabel: 'Needs Integration', sentiment: 'neutral_passive', nextStep: 'proposal_pricing',
    line: 'Completed · Needs Integration · Neutral/Passive', nextStepText: 'Proposal or Pricing',
    summary: 'The product does what they need once it is connected to their identity provider. They want pricing before they spend time on the integration.',
    followUps: [
      { text: 'Share the pricing options', done: true, dueInDays: 1, key: 'share_pricing' },
      { text: 'Send the API guide', done: false, dueInDays: 4 },
    ],
  },
  {
    disposition: 'completed', assessment: 'not_a_fit', sentiment: 'hostile_blocked', nextStep: 'stalled',
    line: 'Completed · Not a Fit · Hostile/Blocked', nextStepText: 'Stalled',
    summary: 'They need an on-premises install, which we do not offer. Their IT director had already chosen another vendor and said so early in the call.',
    followUps: [
      { text: 'Tell the account team the deal is unlikely', done: true, dueInDays: 0 },
    ],
  },
  {
    disposition: 'completed', assessment: 'strong_fit', sentiment: 'champion_engaged', nextStep: 'eval_requested',
    line: 'Completed · Strong Fit · Champion Engaged', nextStepText: 'Evaluation requested',
    summary: 'One sync shown end to end was enough. They want to try it against their own ticketing tool.',
    followUps: [
      { text: 'Send the evaluation plan', done: true, dueInDays: 2 },
      { text: 'Agree success criteria with their IT lead', done: false, dueInDays: 5 },
    ],
  },
  {
    disposition: 'completed', assessment: 'partial_fit', sentiment: 'neutral_passive', nextStep: 'deep_dive_demo',
    line: 'Completed · Partial Fit (Workaround) · Neutral/Passive', nextStepText: 'Deep Dive Demo',
    summary: 'The board landed with operations, less so with finance, who wanted their own measures in it. We ran out of time before the export step.',
    followUps: [
      { text: 'Ask finance for their month-end measures', done: true, dueInDays: 2 },
      { text: 'Prepare a board with those measures', done: false, dueInDays: 6 },
    ],
  },
]

/**
 * A pick's snapshot: a base item by key (the install's row when it still has one, else the base
 * list's own values), or v1.585.0 an item added in Playbooks by its label.
 */
async function basePicks(): Promise<(kind: ReviewChoiceKind, key: string | null, label?: string) => DemoReviewPick | null> {
  const rows = await db.select().from(demoReviewChoices)
  const byKey = new Map(rows.filter((r) => r.key).map((r) => [`${r.kind}:${r.key}`, r]))
  const byLabel = new Map(rows.filter((r) => r.label).map((r) => [`${r.kind}:${r.label!.toLowerCase()}`, r]))
  return (kind, key, label) => {
    if (label) {
      const row = byLabel.get(`${kind}:${label.toLowerCase()}`)
      return row ? toPick(row) : null
    }
    if (!key) return null
    const row = byKey.get(`${kind}:${key}`)
    if (row) return toPick(row)
    const base = BASE_REVIEW_CHOICES.find((b) => b.kind === kind && b.key === key)
    return base ? { choiceId: null, key, label: null, icon: base.icon, iconColor: base.iconColor, category: base.category } : null
  }
}

const DAY = 86_400_000
const dayOf = (d: Date): string => d.toISOString().slice(0, 10)

/** An activity the generator made, with what a demo planned from it needs. */
export interface DemoRecordActivity {
  id: string
  userId: string
  activityTypeId: string
  title: string
  accountName: string | null
  start: Date
  end: Date
}

/** An open Opportunity from the demo CRM data, as an upcoming demo with no activity keeps it (v1.532.1). */
export interface DemoRecordDeal {
  id: string
  name: string
  accountName: string
  salesStage: string
  forecastCategory: string
  amount: number
  /** yyyy-MM-dd */
  closeDate: string
  ownerName: string
}

const HOUR = 3600_000
/** The most demos planned from one person's past activities. */
const LINKED_PER_PERSON = 3
/** The most people whose past demo activities get a demo. */
const LINKED_PEOPLE = 4
/**
 * v1.621.0: the first people (the admin and a teammate) get more past demos, so the Coaching tab's
 * Across Your Demos has enough coached ones to read: one waiting for its review, then one of each sample review.
 */
const COACHED_PEOPLE = 2
const COACHED_PER_PERSON = DEMO_REVIEW_FIXTURES.length + 1
/** When the admin's upcoming demos start, from now, and how long they are. */
const UPCOMING: { inHours: number; minutes: number | null }[] = [
  { inHours: 0.4, minutes: 45 }, // inside the hour: Start a Demo
  { inHours: 50, minutes: 60 },
  { inHours: 146, minutes: 30 },
  { inHours: 0, minutes: null }, // no meeting time yet
]

const clampMinutes = (start: Date, end: Date): number =>
  Math.min(MAX_MEETING_MINUTES, Math.max(MIN_MEETING_MINUTES, Math.round((end.getTime() - start.getTime()) / 60_000)))

/**
 * How a sample demo was presented (v1.557.0): run to the end, being presented now, or paused part way.
 * v1.585.0: or paused part way and left, so demo_run_auto_end ended it after the pause limit.
 */
export type SampleRunKind = 'finished' | 'live' | 'paused' | 'auto_ended'

/** A plan step as the sample runs read it. */
export interface SampleRunStep { id: string; title: string; durationMinutes: number; optional: boolean; role: string }

/** The presenter's own note on the first core step of a finished run (step notes go only to the presenter). */
export const SAMPLE_STEP_NOTE = 'They asked how approvals are delegated during leave. Answer in writing.'

/**
 * The run columns of a sample demo, built from its plan the way the presenter view fills them. A finished run shows
 * every step but the first optional one, which is skipped, with one short pause. A live run started 18 minutes ago
 * and a paused one 70 minutes ago (paused 12 minutes ago): each is on the step its time has reached.
 */
export function sampleRunColumns(args: {
  kind: SampleRunKind
  steps: readonly SampleRunStep[]
  /** When a finished run's meeting started. */
  start: Date | null
  competitorId: string | null
  now: Date
  /** The meeting's length, for the time an auto-ended run counts as presented (at most the meeting). */
  meetingMinutes?: number | null
}): Partial<typeof demos.$inferInsert> {
  const { kind, steps, now } = args
  if (kind === 'auto_ended') return autoEndedRunColumns(args)
  const skipped = kind === 'finished' ? steps.find((x) => x.optional) ?? null : null
  const shown = steps.filter((x) => x !== skipped)
  const pause = kind === 'finished' ? 120 : 0
  const startedAt = kind === 'finished'
    ? new Date((args.start ?? now).getTime() + 3 * 60_000)
    : new Date(now.getTime() - (kind === 'live' ? 18 : 70) * 60_000)
  // A paused run stopped 12 minutes ago, so its time presented ends there.
  const presentedUntil = kind === 'paused' ? now.getTime() - 12 * 60_000 : now.getTime()
  const budget = kind === 'finished' ? Number.POSITIVE_INFINITY : Math.round((presentedUntil - startedAt.getTime()) / 1000)
  const stepSeconds: Record<string, number> = {}
  let used = 0
  let current: string | null = null
  for (const [i, x] of shown.entries()) {
    // A step takes a little more or less than planned, the same every time for the same step.
    const planned = Math.round(x.durationMinutes * 60 * (i % 3 === 0 ? 1.1 : i % 3 === 1 ? 0.9 : 1))
    const take = Math.min(planned, budget - used)
    if (take <= 0) break
    stepSeconds[x.id] = take
    used += take
    current = x.id
  }
  const firstCore = shown.find((x) => x.role === 'core') ?? null
  const state: DemoRunState = {
    currentStepId: current,
    stepSeconds,
    skippedStepIds: skipped ? [skipped.id] : [],
    stepNotes: kind === 'finished' && firstCore ? { [firstCore.id]: SAMPLE_STEP_NOTE } : {},
    competitorIds: kind === 'finished' && args.competitorId ? [args.competitorId] : [],
    events: sampleRunEvents(startedAt, shown.filter((x) => stepSeconds[x.id] !== undefined).map((x) => ({ id: x.id, seconds: stepSeconds[x.id]! })), kind === 'paused' ? new Date(presentedUntil) : null),
    absentPeople: [],
  }
  const ended = kind === 'finished' ? new Date(Math.min(now.getTime(), startedAt.getTime() + (used + pause) * 1000)) : null
  return {
    // Starting a run marks the demo in progress, and it stays so after End until it is reviewed (routes/demoRun.ts).
    status: 'in_progress',
    runStartedAt: startedAt,
    runEndedAt: ended,
    runPausedAt: kind === 'paused' ? new Date(presentedUntil) : null,
    runPausedSeconds: pause,
    runPauseCount: kind === 'live' ? 0 : 1,
    runState: state as unknown as Record<string, unknown>,
  }
}

/**
 * A run the presenter paused part way through and never came back to: the first steps up to about
 * six tenths of the plan, then a pause that demo_run_auto_end ended after DEMO_AUTO_END_PAUSE_HOURS,
 * with the columns that job writes (services/demos/autoEnd.ts). Needs a meeting that started at
 * least that long ago; the caller checks.
 */
function autoEndedRunColumns(args: { steps: readonly SampleRunStep[]; start: Date | null; now: Date; meetingMinutes?: number | null }): Partial<typeof demos.$inferInsert> {
  const startedAt = new Date((args.start ?? args.now).getTime() + 3 * 60_000)
  const budget = Math.round(args.steps.reduce((sum, x) => sum + x.durationMinutes * 60, 0) * 0.6)
  const stepSeconds: Record<string, number> = {}
  let used = 0
  let current: string | null = null
  for (const x of args.steps) {
    const take = Math.min(x.durationMinutes * 60, budget - used)
    if (take <= 0) break
    stepSeconds[x.id] = take
    used += take
    current = x.id
  }
  const pausedAt = new Date(startedAt.getTime() + used * 1000)
  const limitSeconds = DEMO_AUTO_END_PAUSE_HOURS * 3600
  const state: DemoRunState = {
    currentStepId: current,
    stepSeconds,
    skippedStepIds: [],
    stepNotes: {},
    competitorIds: [],
    events: sampleRunEvents(startedAt, args.steps.filter((x) => stepSeconds[x.id] !== undefined).map((x) => ({ id: x.id, seconds: stepSeconds[x.id]! })), pausedAt),
    absentPeople: [],
  }
  return {
    status: 'in_progress',
    runStartedAt: startedAt,
    runEndedAt: new Date(pausedAt.getTime() + limitSeconds * 1000),
    runPausedAt: null,
    runPausedSeconds: limitSeconds,
    runPauseCount: 1,
    runAutoEnded: true,
    runAutoEndReason: 'paused',
    runPresentedSeconds: Math.min(used, (args.meetingMinutes ?? DEMO_DEFAULT_MEETING_MINUTES) * 60),
    runState: state as unknown as Record<string, unknown>,
  }
}

/** The step changes of a sample run, one after the time on each step, and the pause still open when there is one. */
function sampleRunEvents(startedAt: Date, shown: readonly { id: string; seconds: number }[], pausedAt: Date | null): DemoRunEvent[] {
  const events: DemoRunEvent[] = []
  let at = startedAt.getTime()
  for (const step of shown) {
    events.push({ at: new Date(at).toISOString(), kind: 'step', stepId: step.id })
    at += step.seconds * 1000
  }
  if (pausedAt) events.push({ at: pausedAt.toISOString(), kind: 'pause' })
  return events
}

/** The wrap-up a presenter adds to the activity after a reviewed demo, in the English the sample data is written in. */
export function sampleWrapupText(args: {
  title: string
  products: readonly string[]
  review: DemoReviewFixture
  dueDays: readonly (string | null)[]
  steps: readonly SampleRunStep[]
  run: Partial<typeof demos.$inferInsert>
  competitor: string | null
}): string {
  const state = args.run.runState as unknown as DemoRunState
  const sum = summarizeRun(args.steps, state)
  const presented = args.run.runStartedAt && args.run.runEndedAt
    ? Math.round((args.run.runEndedAt.getTime() - args.run.runStartedAt.getTime()) / 1000) - (args.run.runPausedSeconds ?? 0)
    : 0
  const names = (list: readonly { title: string }[]) => list.map((x) => x.title).join(', ')
  return buildWrapupText({
    heading: `Demo wrap-up: ${args.title}`,
    lines: [
      { label: 'Products', value: args.products.join(', ') },
      { label: 'Outcome', value: args.review.line },
      { label: 'Summary', value: args.review.summary },
      { label: 'Next step', value: args.review.nextStepText },
      { label: 'Competitors mentioned', value: state.competitorIds.length > 0 ? args.competitor ?? '' : '' },
    ],
    blocks: [[
      `Presented: ${formatRunClock(presented)} of ${sum.plannedMinutes} min planned`,
      sum.shown.length > 0 ? `Steps shown: ${names(sum.shown)}` : '',
      sum.skipped.length > 0 ? `Steps skipped: ${names(sum.skipped)}` : '',
      sum.notReached.length > 0 ? `Not reached: ${names(sum.notReached)}` : '',
    ].filter(Boolean).join('\n')],
    lists: [{ label: 'Follow-ups', items: args.review.followUps.map((f, i) => `${f.done ? '✓ ' : ''}${f.text}${args.dueDays[i] ? ` (${args.dueDays[i]})` : ''}`) }],
  })
}

/**
 * Marks the demo team's Demo type as a demo type and plans sample demos:
 * a couple from each of the first few people's past Demo activities (those
 * show Review demo; the newest still needs its review, the older has its review), and upcoming ones owned by the generating admin (one
 * inside the hour, two later, one with no time yet). Returns how many it made.
 */
/**
 * A short sample call transcript for a held demo: the presenter walks through the products and
 * the customer side asks and answers, by the names the demo lists (or "Customer" when it names none).
 */
export function sampleTranscriptText(title: string, productNames: readonly string[], customer: readonly (readonly [string, string])[]): string {
  const them = customer.length > 0 ? customer.map(([name]) => name) : ['Customer']
  const who = (i: number) => them[i % them.length]!
  const products = productNames.length > 0 ? productNames.join(' and ') : 'the platform'
  return [
    `Presenter: Thanks for making the time today. The plan is to show ${products} against what you told us in discovery for ${title}.`,
    `${who(0)}: Sounds good. Our main worry is how long it takes us to find who changed what, and to prove it afterwards.`,
    `Presenter: Then let me start there. This is the activity view; every change is listed with who made it and when, and you can filter it down in a couple of clicks.`,
    `${who(1)}: Can we export that for the auditors, or does someone have to take screenshots?`,
    'Presenter: You can schedule it as a report, and it goes out on its own. I will show you the settings after this part.',
    `${who(0)}: That would save us most of a week every quarter. What does the rollout look like for a team our size?`,
    'Presenter: Most teams start with one site for two weeks, then widen it. We can put a hands-on trial together so your team tries it on its own data.',
    `${who(1)}: Let us talk to security first. Can you send the architecture overview and the pricing options?`,
    'Presenter: I will send both today and set up the security review for next week.',
  ].join('\n')
}

/**
 * A sample script (v1.571.0): the first two approved use cases with a main step of each product, in the demo's
 * product order, every step ticked. Products with more use cases show what a script leaves out.
 */
async function sampleScriptFor(productIds: string[]): Promise<DemoScriptItem[]> {
  const [useCaseRows, stepRows] = await Promise.all([
    db.select({ id: demoUseCases.id, productId: demoUseCases.productId }).from(demoUseCases)
      .where(and(inArray(demoUseCases.productId, productIds), isNotNull(demoUseCases.approvedAt)))
      .orderBy(asc(demoUseCases.position), asc(demoUseCases.createdAt)),
    db.select({ useCaseId: demoSteps.useCaseId }).from(demoSteps)
      .where(and(inArray(demoSteps.productId, productIds), isNotNull(demoSteps.approvedAt), eq(demoSteps.role, 'core'))),
  ])
  const shown = new Set(stepRows.map((st) => st.useCaseId))
  return productIds.flatMap((productId) =>
    useCaseRows.filter((u) => u.productId === productId && shown.has(u.id)).slice(0, 2).map((u) => ({ useCaseId: u.id, skipStepIds: [] })))
}

/** v1.585.0: an Orphaned Demos case (src/shared/demoOrphans.ts), as the app itself would have left the demo. */
export type DemoOrphanSample =
  | { kind: 'activity_deleted'; activityTitle: string; activityStart: Date; deletedAt: Date }
  | { kind: 'record_deleted'; checkedAt: Date }

/** The columns detachDemosFromActivities() or the nightly deleted-record check write for an orphan. */
function orphanColumns(o: DemoOrphanSample): Partial<typeof demos.$inferInsert> {
  if (o.kind === 'activity_deleted') {
    return { activityId: null, deletedActivityTitle: o.activityTitle, deletedActivityStart: o.activityStart, activityDeletedAt: o.deletedAt }
  }
  // The Opportunity and the Account behind it were both deleted in the CRM.
  return { crmWhatDeleted: true, crmAccountDeleted: true, crmAccountId: 'demo-acc-090', crmDisconnectCheckedAt: o.checkedAt }
}

/** Who presents what (src/shared/demoPeople.ts): the fixture's specialist on their product, the owner on the rest. */
function presentersFor(fixture: DemoRecordFixture, productIds: readonly string[], productIdByName: ReadonlyMap<string, string>): DemoPresenter[] | null {
  if (!fixture.presenter) return null
  const [product, name] = fixture.presenter
  const theirs = productIdByName.get(product)
  if (!theirs || !productIds.includes(theirs) || !(fixture.internal ?? []).some(([n]) => n === name)) return null
  return productIds.map((productId) => (productId === theirs ? { productId, kind: 'internal' as const, name } : { productId, kind: 'owner' as const, name: '' }))
}

/**
 * What Plan a Demo fills in for a demo still to be presented (v1.585.0): Quick discovery answers to
 * the approved choice questions of its products (and the text kept with them), and on every second
 * demo a question still waiting for approval added to its Quick discovery, answered too, plus two
 * Expected Next Steps from Playbooks (one may be waiting for approval, as Plan a Demo offers them).
 */
async function planDetails(productIds: readonly string[], n: number): Promise<Partial<typeof demos.$inferInsert>> {
  const questions = await db.select({
    id: demoDiscoveryQuestions.id, question: demoDiscoveryQuestions.question, options: demoDiscoveryQuestions.options, approvedAt: demoDiscoveryQuestions.approvedAt,
  }).from(demoDiscoveryQuestions)
    .where(and(eq(demoDiscoveryQuestions.kind, 'choice'), or(inArray(demoDiscoveryQuestions.productId, [...productIds]), isNull(demoDiscoveryQuestions.productId))))
    .orderBy(asc(demoDiscoveryQuestions.position), asc(demoDiscoveryQuestions.createdAt))
  const added = n % 2 === 0 ? questions.filter((q) => !q.approvedAt).slice(0, 1) : []
  const answered = [...questions.filter((q) => q.approvedAt).slice(0, 3), ...added]
  const answers: Record<string, string> = {}
  const texts: Record<string, string> = {}
  for (const [i, q] of answered.entries()) {
    const option = q.options[(i + n) % Math.max(q.options.length, 1)]
    if (!option) continue
    answers[q.id] = option.label
    texts[q.id] = q.question
  }
  const outcomes = n % 2 === 0
    ? await db.select({ id: demoOutcomes.id, label: demoOutcomes.label, allProducts: demoOutcomes.allProducts, approvedAt: demoOutcomes.approvedAt }).from(demoOutcomes).orderBy(asc(demoOutcomes.createdAt))
    : []
  const linkedOutcomes = outcomes.length > 0
    ? new Set((await db.select({ id: demoOutcomeProducts.outcomeId }).from(demoOutcomeProducts).where(inArray(demoOutcomeProducts.productId, [...productIds]))).map((r) => r.id))
    : new Set<string>()
  const inScope = outcomes.filter((o) => o.allProducts || linkedOutcomes.has(o.id))
  const picked = [...inScope.filter((o) => o.approvedAt).slice(0, 1), ...inScope.filter((o) => !o.approvedAt).slice(0, 1)]
  return {
    discoveryAnswers: answers,
    discoveryQuestions: texts,
    discoveryAdded: added.filter((q) => answers[q.id] !== undefined).map((q) => q.id),
    customOutcomes: picked.map((o) => ({ id: o.id, label: o.label })),
  }
}

export async function seedDemoRecords(opts: {
  teamId: string
  adminUserId: string
  /** The Demo activity type of the demo team, if it has one. */
  demoTypeId: string | null
  productIdByName: ReadonlyMap<string, string>
  activities: readonly DemoRecordActivity[]
  /** Open Opportunities the upcoming demos (no activity) are planned for, so their deal bar has Stage, Forecast and Amount. */
  deals?: readonly DemoRecordDeal[]
  /** v1.585.0: whether a CRM is connected; without one, a sample demo names its company and deal as typed text. */
  crmConnected?: boolean
  now: Date
}): Promise<number> {
  const { teamId, adminUserId, demoTypeId, productIdByName, activities, now } = opts
  const deals = opts.deals ?? []
  if (demoTypeId) await db.update(teamActivityTypes).set({ isDemoType: true }).where(eq(teamActivityTypes.id, demoTypeId))

  const pickOf = await basePicks()
  const painByLabel = new Map((await db.select({ id: demoPains.id, label: demoPains.label }).from(demoPains)).map((p) => [p.label.toLowerCase(), p]))
  // The Demo type's Subtypes: a demo planned from an activity takes that activity's, the rest take turns.
  const subtypes = demoTypeId
    ? await db.select({ id: teamActivityTypeSubtypes.id, name: teamActivityTypeSubtypes.name }).from(teamActivityTypeSubtypes)
      .where(eq(teamActivityTypeSubtypes.teamActivityTypeId, demoTypeId)).orderBy(asc(teamActivityTypeSubtypes.sortOrder), asc(teamActivityTypeSubtypes.name))
    : []
  const linkedIds = activities.filter((a) => a.activityTypeId === demoTypeId).map((a) => a.id)
  const activitySubtype = new Map<string, string | null>()
  for (let i = 0; i < linkedIds.length; i += 500) {
    const rows = await db.select({ id: activityRows.id, subtypeId: activityRows.subtypeId }).from(activityRows).where(inArray(activityRows.id, linkedIds.slice(i, i + 500)))
    for (const r of rows) activitySubtype.set(r.id, r.subtypeId)
  }
  let made = 0
  let turn = 0

  let reviewTurn = 0

  /** The approved plan steps of a demo's products and the first competitor card for them, as a run reads them. */
  async function runMaterial(productIds: string[], minutes: number | null): Promise<{ steps: SampleRunStep[]; competitor: { id: string; name: string } | null }> {
    const rows = await db.select({
      id: demoSteps.id, productId: demoSteps.productId, title: demoSteps.title, durationMinutes: demoSteps.durationMinutes,
      optional: demoSteps.optional, role: demoSteps.role, position: demoSteps.position,
    }).from(demoSteps).where(stepsOfferedFor(productIds))
    const [card] = await db.select({ id: demoCompetitorCards.id, name: demoCompetitorCards.competitor }).from(demoCompetitorCards)
      .where(and(or(inArray(demoCompetitorCards.productId, productIds), isNull(demoCompetitorCards.productId)), isNotNull(demoCompetitorCards.approvedAt)))
      .orderBy(asc(demoCompetitorCards.position)).limit(1)
    return { steps: buildDemoPlan(productIds, rows, minutes).steps, competitor: card ?? null }
  }

  const sampleScript = sampleScriptFor
  let scriptTurn = 0
  let detailTurn = 0
  let transcriptTurn = 0

  async function plan(args: {
    userId: string; title: (audience: string) => string; start: Date | null; minutes: number | null; activityId: string | null
    reviewed?: boolean; brief?: boolean; deal?: DemoRecordDeal | null; run?: SampleRunKind; wrapup?: boolean
    /** v1.585.0: typed company and deal names instead of a CRM record (only with no CRM connected). */
    typed?: { company: string; deal: string }
    /** v1.585.0: an Orphaned Demos case, as the deleted-activity path or the nightly deleted-record check leaves it. */
    orphan?: DemoOrphanSample
  }): Promise<void> {
    const fixture = DEMO_RECORD_FIXTURES[turn % DEMO_RECORD_FIXTURES.length]!
    turn += 1
    const productIds = fixture.products.map((n) => productIdByName.get(n)).filter((id): id is string => !!id)
    if (productIds.length === 0) return
    const pain = fixture.pain ? painByLabel.get(fixture.pain.toLowerCase()) ?? null : null
    const fromActivity = args.activityId ? activitySubtype.get(args.activityId) : null
    const subtype = subtypes.find((st) => st.id === fromActivity) ?? subtypes[made % Math.max(subtypes.length, 1)] ?? null
    const review = args.reviewed === true && args.start ? reviewOf(args.start, args.minutes) : null
    // v1.585.0: a No-Show or Cancelled demo was never presented, so it has no run.
    const held = !review || review.fixture.disposition === 'completed'
    // v1.557.0: past demos were run in the presenter view, and two are being presented now.
    const material = args.run && held ? await runMaterial(productIds, args.minutes) : null
    const run = args.run && material ? sampleRunColumns({ kind: args.run, steps: material.steps, start: args.start, competitorId: material.competitor?.id ?? null, now, meetingMinutes: args.minutes }) : {}
    const title = args.typed ? args.typed.company : args.title(fixture.audience)
    const upcoming = !args.run && !args.reviewed
    // Every second demo still to be presented has a script picked; the others run every use case, as before v1.570.0.
    const script = upcoming && scriptTurn++ % 2 === 0 ? await sampleScript(productIds) : []
    // v1.585.0: what Plan a Demo fills in besides, on demos still to be presented.
    const details = upcoming ? await planDetails(productIds, detailTurn++) : null
    // v1.578.0: every demo names its deal. One with no Opportunity (its activity's, or its own) has No deal yet.
    const [linked] = args.activityId
      ? await db.select({ whatId: activityRows.crmWhatId, whatType: activityRows.crmWhatType }).from(activityRows).where(eq(activityRows.id, args.activityId)).limit(1)
      : []
    const hasOpportunity = args.activityId ? !!linked?.whatId && linked.whatType === 'Opportunity' : !!args.deal || !!args.typed
    const [row] = await db.insert(demos).values({
      userId: args.userId,
      teamId,
      activityId: args.activityId,
      title,
      scheduledStart: args.start,
      meetingMinutes: args.minutes,
      painId: pain?.id ?? null,
      painLabel: pain?.label ?? null,
      roles: fixture.roles,
      customerPeople: (fixture.customer ?? []).map(([name, role]) => ({ name, role })),
      internalPeople: (fixture.internal ?? []).map(([name, role]) => ({ name, role })),
      partnerPeople: (fixture.partner ?? []).map(([name, role]) => ({ name, role })),
      expectedOutcomes: fixture.outcomes,
      notes: fixture.notes,
      script,
      subtypeId: subtype?.id ?? null,
      subtypeName: subtype?.name ?? null,
      ...dealColumns(args.activityId || args.typed ? null : args.deal ?? null),
      ...(args.typed ? { dealName: args.typed.deal } : {}),
      noDeal: !hasOpportunity,
      // v1.585.0: a product shown by the specialist from our side, where the plan names one.
      presenters: presentersFor(fixture, productIds, productIdByName),
      ...(details ?? {}),
      ...(args.orphan ? orphanColumns(args.orphan) : {}),
      ...run,
      // A reviewed demo is completed, whatever its run left.
      ...(review?.columns ?? {}),
      // A sample brief, so the Overview shows one without an AI request (Demo Data never makes one).
      ...(args.brief ? { prepBrief: { ...fixture.brief }, prepBriefAt: new Date(now.getTime() - HOUR) } : {}),
    }).returning({ id: demos.id })
    if (!row) return
    await db.insert(demoProducts).values(productIds.map((productId, position) => ({ demoId: row.id, productId, position })))
    made += 1
    // The owner added the wrap-up to the activity after the review, as the Wrap-up card does.
    if (args.wrapup && review && material && args.activityId && run.runEndedAt) {
      const [activity] = await db.select({ notes: activityRows.notes }).from(activityRows).where(eq(activityRows.id, args.activityId)).limit(1)
      // The products by the names the demo shows ("[Demo] Core Platform"), in the demo's order.
      const named = new Map((await db.select({ id: products.id, name: products.name }).from(products).where(inArray(products.id, productIds))).map((x) => [x.id, x.name]))
      const text = sampleWrapupText({
        title, products: productIds.map((id) => named.get(id) ?? ''), review: review.fixture, dueDays: review.dueDays, steps: material.steps, run, competitor: material.competitor?.name ?? null,
      })
      const merged = activity ? applyWrapupToNotes(activity.notes ?? '', '', text) : null
      if (merged !== null) {
        await db.update(activityRows).set({ notes: merged }).where(eq(activityRows.id, args.activityId))
        const at = new Date(Math.min(now.getTime(), (review.columns.reviewedAt as Date).getTime() + HOUR))
        await db.update(demos).set({ wrapupAt: at, wrapupText: text }).where(eq(demos.id, row.id))
      }
    }
    // v1.583.0: every second held, reviewed demo has its call transcript uploaded, so the
    // Call transcript card and Coaching show one (Demo Data never makes an AI request).
    if (review?.fixture.disposition === 'completed' && args.start && transcriptTurn++ % 2 === 0) {
      const named = await db.select({ name: products.name }).from(products).where(inArray(products.id, productIds))
      const body = sampleTranscriptText(title, named.map((n) => n.name), fixture.customer ?? [])
      await db.insert(demoTranscripts).values({
        demoId: row.id, kind: 'upload', fileName: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-call.vtt`,
        body, chars: body.length, attachedBy: args.userId,
        attachedAt: new Date(Math.min(now.getTime(), args.start.getTime() + (args.minutes ?? 60) * 60_000 + HOUR)),
      })
    }
  }

  /** The CRM snapshot a demo with no activity keeps, the same columns a record picked on Plan a Demo fills. */
  function dealColumns(deal: DemoRecordDeal | null): Partial<typeof demos.$inferInsert> {
    if (!deal) return {}
    return {
      crmWhatType: 'Opportunity', crmWhatId: deal.id, crmWhatName: deal.name, crmAccountName: deal.accountName,
      crmSalesStage: deal.salesStage, crmForecastCategory: deal.forecastCategory, crmAmount: deal.amount.toFixed(2),
      crmCloseDate: deal.closeDate, crmOwnerName: deal.ownerName,
    }
  }

  /** The review columns of a demo reviewed the day after its meeting, with the fixture they came from. */
  function reviewOf(start: Date, minutes: number | null): { columns: Partial<typeof demos.$inferInsert>; fixture: DemoReviewFixture; dueDays: (string | null)[] } {
    const review = DEMO_REVIEW_FIXTURES[reviewTurn % DEMO_REVIEW_FIXTURES.length]!
    reviewTurn += 1
    const ended = start.getTime() + (minutes ?? 60) * 60_000
    const followUps: DemoFollowUp[] = review.followUps.map((f, i) => {
      const from = f.key ? pickOf('follow_up', f.key) : null
      return {
        id: `demo-follow-up-${reviewTurn}-${i + 1}`, text: f.text, done: f.done, due: f.dueInDays === null ? null : dayOf(new Date(ended + f.dueInDays * DAY)),
        choiceId: from?.choiceId ?? null, icon: from?.icon ?? null, iconColor: from?.iconColor ?? null,
      }
    })
    return {
      columns: {
        status: 'completed', disposition: review.disposition, outcomeSummary: review.summary, followUps,
        // A written-in assessment falls back to its nearest base item when the sample contributors' items are missing.
        reviewAssessment: review.assessmentLabel ? pickOf('assessment', null, review.assessmentLabel) ?? pickOf('assessment', 'partial_fit') : pickOf('assessment', review.assessment),
        reviewSentiment: pickOf('sentiment', review.sentiment),
        reviewNextStep: pickOf('next_step', review.nextStep),
        reviewedAt: new Date(Math.min(now.getTime(), ended + DAY)),
      },
      fixture: review,
      dueDays: followUps.map((f) => f.due),
    }
  }

  // Demos planned from past Demo activities, newest first, a few people only.
  const demoActivities = demoTypeId
    // Customer demos only: an internal one has no account to name the demo after.
    ? activities.filter((a) => a.activityTypeId === demoTypeId && !!a.accountName && a.end.getTime() <= now.getTime())
    : []
  const byPerson = new Map<string, DemoRecordActivity[]>()
  for (const a of [...demoActivities].sort((x, y) => y.start.getTime() - x.start.getTime())) {
    byPerson.set(a.userId, [...(byPerson.get(a.userId) ?? []), a])
  }
  // The admin first, so their own week shows a Review demo when they have a Demo activity.
  const owners = [...byPerson.keys()].sort((a, b) => Number(b === adminUserId) - Number(a === adminUserId)).slice(0, LINKED_PEOPLE)
  // v1.609.0: activity types are random, so these people can have too few past demos for one of every sample review.
  // Then each of them shows more: everyone's newest stays without a review, and one demo is left paused.
  const demosOf = (i: number, perPerson: number) => (i < COACHED_PEOPLE ? Math.max(perPerson, COACHED_PER_PERSON) : perPerson)
  const reviewsWith = (perPerson: number) => owners.reduce((sum, u, i) => sum + Math.min(byPerson.get(u)!.length, demosOf(i, perPerson)) - 1, -1)
  const mostPerPerson = Math.max(0, ...owners.map((u) => byPerson.get(u)!.length))
  let perPerson = LINKED_PER_PERSON
  while (perPerson < mostPerPerson && reviewsWith(perPerson) < DEMO_REVIEW_FIXTURES.length) perPerson += 1
  // v1.585.0: one teammate's newest demo was paused part way and left, so it ended on its own (the amber timer).
  // Its meeting has to be long enough ago for the pause limit to have run out.
  let autoEnded = false
  for (const [ownerIndex, userId] of owners.entries()) {
    // The newest is left waiting for its review; the older ones have theirs.
    for (const [i, a] of byPerson.get(userId)!.slice(0, demosOf(ownerIndex, perPerson)).entries()) {
      // The newest one old enough for the pause limit to have run out (not always the newest: a demo from this
      // morning hasn't reached it yet, which made this depend on the time of day). It waits for its review.
      const leftPaused = !autoEnded && userId !== adminUserId && a.start.getTime() + (DEMO_AUTO_END_PAUSE_HOURS + 1) * HOUR <= now.getTime()
      if (leftPaused) autoEnded = true
      await plan({
        reviewed: i > 0 && !leftPaused,
        // Every past demo was run to the end (one left paused); the reviewed ones also have their wrap-up in the activity.
        // A No-Show or Cancelled one was never presented (plan() leaves out its run).
        run: leftPaused ? 'auto_ended' : 'finished',
        wrapup: i > 0 && !leftPaused,
        userId,
        title: (audience) => `${a.accountName ?? a.title}, ${audience}`,
        start: a.start,
        minutes: clampMinutes(a.start, a.end),
        activityId: a.id,
      })
    }
  }

  // Upcoming demos for the generating admin, named after accounts in the demo data.
  const accounts = [...new Set(activities.map((a) => a.accountName).filter((n): n is string => !!n))]

  // v1.557.0: two demos being presented now, so the Demos list has its In progress group with Live and Paused.
  // The admin's is live (Resume is theirs); a teammate's is paused. A paused run ends on its own after 6 hours
  // (demo_run_auto_end), and a live one stays live until it is ended, as a real one would.
  const pausedOwner = owners.find((u) => u !== adminUserId) ?? adminUserId
  for (const [i, kind] of (['live', 'paused'] as const).entries()) {
    const deal = deals.length > 0 ? deals[(UPCOMING.length + i) % deals.length]! : null
    const account = deal?.accountName ?? accounts[(UPCOMING.length + i) % Math.max(accounts.length, 1)] ?? 'Acme Corp'
    await plan({
      deal,
      run: kind,
      userId: kind === 'live' ? adminUserId : pausedOwner,
      title: (audience) => `${account}, ${audience}`,
      start: new Date(now.getTime() - (kind === 'live' ? 20 : 75) * 60_000),
      minutes: 60,
      activityId: null,
    })
  }
  for (const [i, slot] of UPCOMING.entries()) {
    // v1.532.1: each is planned for an open Opportunity, so Plan a Demo's deal bar shows its Stage, Forecast and Amount.
    const deal = deals.length > 0 ? deals[i % deals.length]! : null
    const account = deal?.accountName ?? accounts[i % Math.max(accounts.length, 1)] ?? 'Acme Corp'
    await plan({
      deal,
      userId: adminUserId,
      title: (audience) => `${account}, ${audience}`,
      start: slot.minutes === null ? null : new Date(now.getTime() + slot.inHours * HOUR),
      minutes: slot.minutes,
      activityId: null,
      brief: slot.minutes !== null,
      // v1.585.0: with no CRM connected, Plan a Demo takes typed names; the demo with no time yet shows them.
      ...(slot.minutes === null && !opts.crmConnected ? { typed: { company: account, deal: 'Platform rollout' } } : {}),
    })
  }

  // v1.585.0: two upcoming demos of a teammate's for the Orphaned Demos dashboard: one whose activity was
  // deleted (the demo kept the record from it), one whose Opportunity and its Account were deleted in the CRM.
  const orphanOwner = owners.find((u) => u !== adminUserId)
  if (orphanOwner && deals.length > 0) {
    const deal = deals[2 % deals.length]!
    const start = new Date(now.getTime() + 4 * 24 * HOUR)
    await plan({
      deal,
      userId: orphanOwner,
      title: (audience) => `${deal.accountName}, ${audience}`,
      start,
      minutes: 45,
      activityId: null,
      orphan: { kind: 'activity_deleted', activityTitle: `${deal.accountName} demo`, activityStart: start, deletedAt: new Date(now.getTime() - 2 * 24 * HOUR) },
    })
    const gone: DemoRecordDeal = { ...deals[0]!, id: 'demo-opp-090', name: 'Uniform Bio Platform', accountName: 'Uniform Bio', amount: 110000 }
    await plan({
      deal: gone,
      userId: orphanOwner,
      title: (audience) => `${gone.accountName}, ${audience}`,
      start: new Date(now.getTime() + 9 * 24 * HOUR),
      minutes: 60,
      activityId: null,
      orphan: { kind: 'record_deleted', checkedAt: now },
    })
  }
  return made
}

/** How many of the owner's notes each sample demo gets. */
const NOTES_PER_DEMO = 2

/**
 * Attaches a couple of each owner's own shared notes to the sample demos, so
 * the run sheet shows notes from My Notes. Run after the demo notes exist.
 * A person with few notes gets them on the demos nearest to now; each demo
 * gets different notes.
 */
export async function attachDemoRecordNotes(teamId: string, now: Date = new Date()): Promise<number> {
  const rowsOfTeam = await db.select({ id: demos.id, userId: demos.userId, start: demos.scheduledStart }).from(demos).where(eq(demos.teamId, teamId))
  if (rowsOfTeam.length === 0) return 0
  // Nearest to now first, so the demo a person opens next is the one with notes when they have few.
  const distance = (d: { start: Date | null }) => (d.start ? Math.abs(d.start.getTime() - now.getTime()) : Number.MAX_SAFE_INTEGER)
  const planned = [...rowsOfTeam].sort((a, b) => distance(a) - distance(b) || a.id.localeCompare(b.id))
  const owners = [...new Set(planned.map((d) => d.userId))]
  const notes = await db.select({ id: activityNotes.id, createdBy: activityNotes.createdBy }).from(activityNotes)
    .innerJoin(activities, eq(activities.id, activityNotes.activityId))
    .where(and(eq(activities.teamId, teamId), inArray(activityNotes.createdBy, owners), eq(activityNotes.isPrivate, false)))
    .orderBy(desc(activityNotes.createdAt), activityNotes.id)
  const next = new Map<string, number>()
  const rows: (typeof demoNotes.$inferInsert)[] = []
  for (const d of planned) {
    const mine = notes.filter((n) => n.createdBy === d.userId)
    const from = next.get(d.userId) ?? 0
    const picked = mine.slice(from, from + NOTES_PER_DEMO)
    next.set(d.userId, from + picked.length)
    picked.forEach((n, position) => rows.push({ demoId: d.id, noteId: n.id, position }))
  }
  if (rows.length > 0) await db.insert(demoNotes).values(rows)
  return rows.length
}

/** Team templates for Plan a Demo (v1.494.0): name, description, length and which fixture's choices they hold. */
export const DEMO_TEMPLATE_FIXTURES: { name: string; description: string; minutes: number; fixture: number }[] = [
  { name: 'First look: intake and ownership', description: 'A first demo for an operations team that routes requests by hand.', minutes: 45, fixture: 0 },
  { name: 'Reporting deep dive', description: 'Boards and measures for finance and operations.', minutes: 60, fixture: 1 },
  { name: 'Security review', description: 'Access reviews and the leaver flow for a security team.', minutes: 60, fixture: 2 },
  { name: 'Executive briefing', description: 'One workflow and one board in thirty minutes.', minutes: 30, fixture: 4 },
]

/**
 * Sample team templates for the demo team, so Plan a Demo has something to
 * start from. They belong to the team, so they go with it on Remove.
 * Run after seedDemoRecords: some of the sample demos are marked as planned from one.
 * Returns how many it made.
 */
export async function seedDemoTemplates(opts: { teamId: string; adminUserId: string; productIdByName: ReadonlyMap<string, string> }): Promise<number> {
  const { teamId, adminUserId, productIdByName } = opts
  const painByLabel = new Map((await db.select({ id: demoPains.id, label: demoPains.label }).from(demoPains)).map((p) => [p.label.toLowerCase(), p.id]))
  // v1.585.0: the first template also keeps a script, a Subtype of the team's demo type and an Expected Next Step
  // from Playbooks, as Save as template keeps them from a demo.
  const [demoType] = await db.select({ id: teamActivityTypes.id }).from(teamActivityTypes)
    .where(and(eq(teamActivityTypes.teamId, teamId), eq(teamActivityTypes.isDemoType, true))).limit(1)
  const [subtype] = demoType
    ? await db.select({ name: teamActivityTypeSubtypes.name }).from(teamActivityTypeSubtypes)
      .where(eq(teamActivityTypeSubtypes.teamActivityTypeId, demoType.id)).orderBy(asc(teamActivityTypeSubtypes.sortOrder), asc(teamActivityTypeSubtypes.name)).limit(1)
    : []
  const [allProductsOutcome] = await db.select({ id: demoOutcomes.id, label: demoOutcomes.label }).from(demoOutcomes)
    .where(and(eq(demoOutcomes.allProducts, true), isNotNull(demoOutcomes.approvedAt))).orderBy(asc(demoOutcomes.createdAt)).limit(1)
  let made = 0
  for (const item of DEMO_TEMPLATE_FIXTURES) {
    const fixture = DEMO_RECORD_FIXTURES[item.fixture]
    if (!fixture) continue
    const productIds = fixture.products.map((n) => productIdByName.get(n)).filter((id): id is string => !!id)
    if (productIds.length === 0) continue
    const [row] = await db.insert(demoTemplates).values({
      scope: 'team',
      teamId,
      name: item.name,
      description: item.description,
      meetingMinutes: item.minutes,
      painId: fixture.pain ? painByLabel.get(fixture.pain.toLowerCase()) ?? null : null,
      roles: fixture.roles,
      expectedOutcomes: fixture.outcomes,
      notes: fixture.notes,
      createdBy: adminUserId,
      ...(made === 0 ? {
        script: await sampleScriptFor(productIds),
        subtypeName: subtype?.name ?? null,
        customOutcomes: allProductsOutcome ? [{ id: allProductsOutcome.id, label: allProductsOutcome.label }] : [],
      } : {}),
    }).returning({ id: demoTemplates.id })
    if (!row) continue
    await db.insert(demoTemplateProducts).values(productIds.map((productId, position) => ({ templateId: row.id, productId, position })))
    // Every other template is also what the sample demos with the same choices were planned from,
    // so some demo cards carry the template mark and some don't (v1.498.0).
    if (made % 2 === 0) {
      await db.update(demos).set({ templateId: row.id, templateName: item.name }).where(and(eq(demos.teamId, teamId), eq(demos.notes, fixture.notes)))
    }
    made += 1
  }
  return made
}
