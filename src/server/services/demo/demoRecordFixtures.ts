import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, activityNotes, demoNotes, demoPains, demoProducts, demos, demoTemplateProducts, demoTemplates, teamActivityTypes, teamActivityTypeSubtypes } from '../../../../drizzle/schema.js'
import { MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from '../../../shared/demoPlan.js'
import type { ExpectedOutcomeKey } from '../../../shared/demoRecord.js'
import type { DemoBriefContent } from '../../../shared/demoBrief.js'
import type { DemoFollowUp, DemoOutcomeKey } from '../../../shared/demoReview.js'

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

interface DemoReviewFixture {
  outcome: DemoOutcomeKey
  summary: string
  nextStep: string
  /** Follow-ups, with how many days after the demo each is due. */
  followUps: { text: string; done: boolean; dueInDays: number | null }[]
}

/**
 * What came of the reviewed sample demos (v1.495.0), used in turn. Each
 * person's newest past demo is left without one, so it shows as Needs review.
 */
export const DEMO_REVIEW_FIXTURES: DemoReviewFixture[] = [
  {
    outcome: 'landed_well',
    summary: 'The intake and ownership flow matched how they want to work. They asked how approvals are delegated during leave, and whether reports can be scheduled.',
    nextStep: 'Technical deep dive with their administrator',
    followUps: [
      { text: 'Send the recording and the run sheet', done: true, dueInDays: 1 },
      { text: 'Answer the delegation question in writing', done: true, dueInDays: 2 },
      { text: 'Book the technical deep dive', done: false, dueInDays: 7 },
    ],
  },
  {
    outcome: 'mixed',
    summary: 'The board landed with operations, less so with finance, who wanted their own measures in it. We ran out of time before the export step.',
    nextStep: 'Second session for finance with their measures loaded',
    followUps: [
      { text: 'Ask finance for their month-end measures', done: true, dueInDays: 2 },
      { text: 'Prepare a board with those measures', done: false, dueInDays: 6 },
    ],
  },
  {
    outcome: 'did_not_land',
    summary: 'They expected a hosted option in their own region, which changed what they wanted to see. Most of the planned steps did not apply.',
    nextStep: 'Check regional hosting options before any follow-up',
    followUps: [
      { text: 'Confirm regional hosting options', done: false, dueInDays: 3 },
    ],
  },
  {
    outcome: 'landed_well',
    summary: 'One sync shown end to end was enough. They want to try it against their own ticketing tool.',
    nextStep: 'Start an evaluation with their test system',
    followUps: [
      { text: 'Send the evaluation plan', done: true, dueInDays: 2 },
      { text: 'Agree success criteria with their IT lead', done: false, dueInDays: 5 },
    ],
  },
]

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
const LINKED_PER_PERSON = 2
/** The most people whose past demo activities get a demo. */
const LINKED_PEOPLE = 4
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
 * Marks the demo team's Demo type as a demo type and plans sample demos:
 * a couple from each of the first few people's past Demo activities (those
 * show Review demo; the newest still needs its review, the older has an outcome), and upcoming ones owned by the generating admin (one
 * inside the hour, two later, one with no time yet). Returns how many it made.
 */
export async function seedDemoRecords(opts: {
  teamId: string
  adminUserId: string
  /** The Demo activity type of the demo team, if it has one. */
  demoTypeId: string | null
  productIdByName: ReadonlyMap<string, string>
  activities: readonly DemoRecordActivity[]
  /** Open Opportunities the upcoming demos (no activity) are planned for, so their deal bar has Stage, Forecast and Amount. */
  deals?: readonly DemoRecordDeal[]
  now: Date
}): Promise<number> {
  const { teamId, adminUserId, demoTypeId, productIdByName, activities, now } = opts
  const deals = opts.deals ?? []
  if (demoTypeId) await db.update(teamActivityTypes).set({ isDemoType: true }).where(eq(teamActivityTypes.id, demoTypeId))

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

  async function plan(args: { userId: string; title: (audience: string) => string; start: Date | null; minutes: number | null; activityId: string | null; reviewed?: boolean; brief?: boolean; deal?: DemoRecordDeal | null }): Promise<void> {
    const fixture = DEMO_RECORD_FIXTURES[turn % DEMO_RECORD_FIXTURES.length]!
    turn += 1
    const productIds = fixture.products.map((n) => productIdByName.get(n)).filter((id): id is string => !!id)
    if (productIds.length === 0) return
    const pain = fixture.pain ? painByLabel.get(fixture.pain.toLowerCase()) ?? null : null
    const fromActivity = args.activityId ? activitySubtype.get(args.activityId) : null
    const subtype = subtypes.find((st) => st.id === fromActivity) ?? subtypes[made % Math.max(subtypes.length, 1)] ?? null
    const [row] = await db.insert(demos).values({
      userId: args.userId,
      teamId,
      activityId: args.activityId,
      title: args.title(fixture.audience),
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
      subtypeId: subtype?.id ?? null,
      subtypeName: subtype?.name ?? null,
      ...dealColumns(args.activityId ? null : args.deal ?? null),
      ...reviewOf(args.reviewed === true && args.start ? args.start : null, args.minutes),
      // A sample brief, so the Overview shows one without an AI request (Demo Data never makes one).
      ...(args.brief ? { prepBrief: { ...fixture.brief }, prepBriefAt: new Date(now.getTime() - HOUR) } : {}),
    }).returning({ id: demos.id })
    if (!row) return
    await db.insert(demoProducts).values(productIds.map((productId, position) => ({ demoId: row.id, productId, position })))
    made += 1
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

  /** The review columns of a demo reviewed the day after its meeting; nothing for one still waiting. */
  function reviewOf(start: Date | null, minutes: number | null): Partial<typeof demos.$inferInsert> {
    if (!start) return {}
    const review = DEMO_REVIEW_FIXTURES[reviewTurn % DEMO_REVIEW_FIXTURES.length]!
    reviewTurn += 1
    const ended = start.getTime() + (minutes ?? 60) * 60_000
    const followUps: DemoFollowUp[] = review.followUps.map((f, i) => ({
      id: `demo-follow-up-${reviewTurn}-${i + 1}`, text: f.text, done: f.done, due: f.dueInDays === null ? null : dayOf(new Date(ended + f.dueInDays * DAY)),
    }))
    return {
      status: 'completed', outcome: review.outcome, outcomeSummary: review.summary, nextStep: review.nextStep, followUps,
      reviewedAt: new Date(Math.min(now.getTime(), ended + DAY)),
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
  for (const userId of owners) {
    // The newest is left waiting for its review; the older ones have an outcome.
    for (const [i, a] of byPerson.get(userId)!.slice(0, LINKED_PER_PERSON).entries()) {
      await plan({
        reviewed: i > 0,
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
