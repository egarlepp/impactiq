import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  demoDiscoveryQuestions, demoOpenQuestions, demoQuestionLinks, demoSteps, demoStories, demoUseCaseLinks, demoUseCases, demoValueStatements,
} from '../../../../drizzle/schema.js'
import type { ExpectedOutcomeKey } from '../../../shared/demoRecord.js'
import { stepsInUseCaseOrder } from '../../../shared/demoUseCases.js'
import { closeUseCaseGaps, regroupSteps } from '../playbooks/useCases.js'

// Sample Use Cases for the Demo Data products (v1.547.0). Each one names, by
// their text, the sample steps it shows and the sample value statements, story
// and open-ended questions it draws on. The rows belong to the demo products
// and are removed with them, so no ids are kept in the seed record.

export interface DemoUseCaseFixture {
  /** The demo product's name without the "[Demo] " prefix. */
  product: string
  title: string
  goal: string
  successSignal: string
  outcomes: ExpectedOutcomeKey[]
  /** Titles of the product's sample steps, in order. */
  steps: string[]
  /** Value statements, by statement. */
  values: string[]
  /** Stories, by title. */
  stories: string[]
  /** Open-ended questions, by question. */
  questions: string[]
}

export const DEMO_USE_CASE_FIXTURES: DemoUseCaseFixture[] = [
  {
    product: 'Core Platform', title: 'Every request has an owner',
    goal: 'Requests stop getting lost: each one has an owner, a due date and a status the requester can see.',
    successSignal: 'They describe one of their own request types and ask how it would be routed.',
    outcomes: ['evaluation'],
    steps: ['Set the scene', 'A request from intake to done'],
    values: ['Every request has a named owner and a due date, so nothing waits in a shared inbox.', 'One place to work means less time lost moving between tools and fewer things dropped on the way.'],
    stories: ['No more requests lost in a shared inbox'],
    questions: ['How is this better or worse than what you do today?', 'How would this impact your team or organization?'],
  },
  {
    product: 'Core Platform', title: 'Change the process yourself',
    goal: 'The team that owns a process changes it the same day, with a record of who changed what.',
    successSignal: 'They ask who on their side would own the workflow editor.',
    outcomes: ['deep_dive'],
    steps: ['Change a workflow without a developer', 'Audit trail and permissions', 'Recap and next step'],
    values: ['Process changes are made in a visual editor by the team that owns the process, with no code release.'],
    stories: ['Starting small and proving it'],
    questions: ['Is there anything you would want to change?'],
  },
  {
    product: 'Analytics', title: 'Know why a number moved',
    goal: 'A leader who sees a number move can find the reason in the same meeting.',
    successSignal: 'They name a figure from their last review and ask to trace it.',
    outcomes: ['deep_dive'],
    steps: ['The question behind the report', 'From a number to the reason'],
    values: ['Every number on a dashboard opens to the rows behind it, so a change can be traced in two clicks.'],
    stories: [],
    questions: ['What could you do with this data that you cannot do now?'],
  },
  {
    product: 'Analytics', title: 'A monthly report that builds itself',
    goal: 'The monthly pack is ready without anyone copying figures by hand.',
    successSignal: 'They ask how long it would take to rebuild their own monthly pack.',
    outcomes: ['evaluation'],
    steps: ['Build a view in a few minutes', 'Scheduled reports', 'Recap and next step'],
    values: ['The monthly report builds itself, so the reporting team spends the first week of the month on answers instead of spreadsheets.'],
    stories: ['Month-end in two days instead of eight'],
    questions: ['How would you use this feature, and how often?'],
  },
  {
    product: 'Integrations Hub', title: 'Stop re-keying between systems',
    goal: 'Data entered once reaches every system that needs it.',
    successSignal: 'They list the systems they would connect first.',
    outcomes: ['evaluation'],
    steps: ['Where the re-keying happens', 'Connect and map'],
    values: ['One place to work means less time lost moving between tools and fewer things dropped on the way.'],
    stories: ['Starting small and proving it'],
    questions: ['Which of your systems would you connect first?'],
  },
  {
    product: 'Integrations Hub', title: 'Find a failed sync before a customer does',
    goal: 'When a sync fails, the team knows which record and why before anyone outside notices.',
    successSignal: 'They ask who on their side would get the alert.',
    outcomes: ['evaluation', 'deep_dive'],
    steps: ['When a sync fails', 'Build a custom connector', 'Recap and next step'],
    values: ['A failed sync raises an alert with the record and the reason, before a customer notices.'],
    // No story yet, so the page shows what a use case with a gap looks like.
    stories: [],
    questions: ['What problem or problems would this solve?'],
  },
  {
    product: 'Security Add-on', title: 'Access ends when someone leaves',
    goal: 'Access is given by role and ends the day someone leaves, with no ticket to chase.',
    successSignal: 'They ask how the leaver feed would connect to their HR system.',
    outcomes: ['security_review'],
    steps: ['What the security review asks for', 'Sign-in and user lifecycle'],
    values: ['Access ends the day someone leaves, and the review that proves it is ready for the auditor.'],
    stories: ['An access review the auditor accepted first time'],
    questions: ['How is this better or worse than what you do today?'],
  },
  {
    product: 'Security Add-on', title: 'Proof ready for the auditor',
    goal: 'The evidence an auditor asks for is an export, not a project.',
    successSignal: 'They ask to send the export to their audit team.',
    outcomes: ['security_review', 'proposal'],
    steps: ['Roles and access reviews', 'Audit log export', 'Recap and next step'],
    values: ['Access ends the day someone leaves, and the review that proves it is ready for the auditor.'],
    stories: ['An access review the auditor accepted first time'],
    questions: ['What stands out the most so far?'],
  },
]

/** A contributor's own use case, waiting for approval, so the page has a User Created group. */
export const DEMO_USER_CREATED_USE_CASE = {
  product: 'Core Platform',
  title: 'Onboard a new team member',
  goal: 'A new joiner handles their first request on day one, because the steps are in the product.',
  successSignal: 'They ask how long their last new hire took to get up to speed.',
}

/**
 * A sample use case kept for All products (v1.585.0): told in every demo, ahead of the products' own. It has no
 * product to go with, so the seed record keeps its id (demoContentFixtures.ts) and removeDemoSharedUseCases()
 * deletes exactly that.
 */
export const DEMO_SHARED_USE_CASE = {
  title: 'Agree what a good outcome looks like',
  goal: 'Before any screen is shown, the room agrees what they want to walk away with today.',
  successSignal: 'Someone on their side restates the goal in their own words.',
  questions: ['What problem or problems would this solve?'],
  steps: [{
    title: 'Confirm the goal for today', minutes: 3, icon: 'Target',
    talk: ['Before I show anything: here is what I heard you want to get out of today.', 'Did I get that right, and has anything changed since we last spoke?'],
    doSteps: [['Show the agenda slide with their goals in their words', 'Agenda', 'Leave it up until someone answers.']] as [string, string, string][],
    keyPoints: ['The demo is measured against their goal, not our feature list.'],
    why: 'A demo that starts from the buyer\'s goal gets judged on that goal.',
    checkIn: 'Is that still the right goal for today?',
  }],
}

/** Removes the sample All products use cases by the ids the seed kept, with their steps; what is left is renumbered. */
export async function removeDemoSharedUseCases(useCaseIds: readonly string[]): Promise<void> {
  if (useCaseIds.length === 0) return
  await db.transaction(async (tx) => {
    await tx.delete(demoSteps).where(inArray(demoSteps.useCaseId, [...useCaseIds]))
    await tx.delete(demoUseCases).where(inArray(demoUseCases.id, [...useCaseIds]))
    await closeUseCaseGaps(tx, null)
    await regroupSteps(tx, null)
  })
}

/**
 * Adds the sample use cases and puts each product's sample steps in them.
 * Runs after the script libraries are seeded; a library item that is not
 * there (or not approved) is simply not tied in. Returns how many were added, and the ids of the ones kept for
 * All products.
 */
export async function seedDemoUseCases(opts: {
  adminUserId: string
  productIdByName: ReadonlyMap<string, string>
  /** A sample contributor for the unapproved use case; null adds none. */
  contributorId: string | null
  now?: Date
}): Promise<{ added: number; sharedUseCaseIds: string[] }> {
  const { adminUserId, productIdByName, contributorId } = opts
  const now = opts.now ?? new Date()
  const key = (s: string) => s.trim().toLowerCase()
  const byText = <T extends { id: string }>(rows: T[], text: (r: T) => string) => new Map(rows.map((r) => [key(text(r)), r.id]))

  // Read everything first: nothing below queries inside a transaction.
  const values = byText(await db.select({ id: demoValueStatements.id, text: demoValueStatements.statement }).from(demoValueStatements).where(isNotNull(demoValueStatements.approvedAt)), (r) => r.text)
  const stories = byText(await db.select({ id: demoStories.id, text: demoStories.title }).from(demoStories).where(isNotNull(demoStories.approvedAt)), (r) => r.text)
  const questions = byText(await db.select({ id: demoOpenQuestions.id, text: demoOpenQuestions.question }).from(demoOpenQuestions).where(isNotNull(demoOpenQuestions.approvedAt)), (r) => r.text)
  // Open-ended questions for every product that no sample use case picks: one is tied to a single step below.
  const picked = new Set(DEMO_USE_CASE_FIXTURES.flatMap((f) => f.questions.map(key)))
  const spareQuestions = (await db.select({ id: demoOpenQuestions.id, text: demoOpenQuestions.question }).from(demoOpenQuestions)
    .where(and(isNotNull(demoOpenQuestions.approvedAt), eq(demoOpenQuestions.allProducts, true))).orderBy(asc(demoOpenQuestions.createdAt), asc(demoOpenQuestions.id)))
    .filter((q) => !picked.has(key(q.text))).map((q) => q.id)
  const found = (map: Map<string, string>, texts: string[]) => texts.flatMap((x) => { const id = map.get(key(x)); return id ? [id] : [] })

  let added = 0
  for (const [product, productId] of productIdByName) {
    const fixtures = DEMO_USE_CASE_FIXTURES.filter((f) => f.product === product)
    if (fixtures.length === 0) continue
    const steps = await db.select({ id: demoSteps.id, title: demoSteps.title, position: demoSteps.position }).from(demoSteps).where(eq(demoSteps.productId, productId))
    const useCaseIds: string[] = []
    const stepUseCase = new Map<string, string>()
    for (const [position, f] of fixtures.entries()) {
      const [row] = await db.insert(demoUseCases).values({
        productId, position, title: f.title, goal: f.goal, successSignal: f.successSignal,
        createdBy: adminUserId, approvedAt: now, approvedBy: adminUserId, updatedBy: adminUserId,
      }).returning({ id: demoUseCases.id })
      if (!row) continue
      added += 1
      useCaseIds.push(row.id)
      const links = [
        ...f.outcomes.map((outcomeKey) => ({ outcomeKey })),
        ...found(values, f.values).map((valueId) => ({ valueId })),
        ...found(stories, f.stories).map((storyId) => ({ storyId })),
        ...found(questions, f.questions).map((questionId) => ({ questionId })),
      ]
      if (links.length > 0) await db.insert(demoUseCaseLinks).values(links.map((l, i) => ({ useCaseId: row.id, position: i, ...l })))
      const mine = steps.filter((s) => f.steps.some((title) => key(title) === key(s.title))).map((s) => s.id)
      for (const id of mine) stepUseCase.set(id, row.id)
      if (mine.length > 0) await db.update(demoSteps).set({ useCaseId: row.id }).where(and(eq(demoSteps.productId, productId), inArray(demoSteps.id, mine)))
    }
    // The product's steps run use case by use case, the order every reader expects.
    const ordered = stepsInUseCaseOrder(steps.map((s) => ({ ...s, useCaseId: stepUseCase.get(s.id) ?? null })).sort((a, b) => a.position - b.position), useCaseIds)
    for (const [index, step] of ordered.entries()) {
      if (step.position !== index) await db.update(demoSteps).set({ position: index }).where(eq(demoSteps.id, step.id))
    }
    // Ask During samples (v1.584.0): the product's first discovery question is tied to the first step,
    // its second to the whole second use case, and a spare open-ended question to the first use case's last step.
    const own = await db.select({ id: demoDiscoveryQuestions.id }).from(demoDiscoveryQuestions)
      .where(and(eq(demoDiscoveryQuestions.productId, productId), isNotNull(demoDiscoveryQuestions.approvedAt))).orderBy(asc(demoDiscoveryQuestions.position))
    const firstSteps = ordered.filter((st) => st.useCaseId === useCaseIds[0])
    const ties: (typeof demoQuestionLinks.$inferInsert)[] = []
    if (own[0] && firstSteps[0]) ties.push({ discoveryQuestionId: own[0].id, stepId: firstSteps[0].id })
    if (own[1] && useCaseIds[1]) ties.push({ discoveryQuestionId: own[1].id, useCaseId: useCaseIds[1] })
    const spare = spareQuestions[added % Math.max(1, spareQuestions.length)]
    const lastStep = firstSteps[firstSteps.length - 1]
    if (spare && lastStep) ties.push({ openQuestionId: spare, stepId: lastStep.id })
    if (ties.length > 0) await db.insert(demoQuestionLinks).values(ties)
  }

  // The use case kept for All products, after any an admin already keeps there. Counts are read before the inserts.
  const sharedUseCaseIds: string[] = []
  const [[useCaseCount], [stepCount]] = await Promise.all([
    db.select({ count: sql<string>`count(*)` }).from(demoUseCases).where(isNull(demoUseCases.productId)),
    db.select({ count: sql<string>`count(*)` }).from(demoSteps).where(isNull(demoSteps.productId)),
  ])
  const [shared] = await db.insert(demoUseCases).values({
    productId: null, position: Number(useCaseCount?.count ?? 0), title: DEMO_SHARED_USE_CASE.title, goal: DEMO_SHARED_USE_CASE.goal,
    successSignal: DEMO_SHARED_USE_CASE.successSignal, createdBy: adminUserId, approvedAt: now, approvedBy: adminUserId, updatedBy: adminUserId,
  }).returning({ id: demoUseCases.id })
  if (shared) {
    added += 1
    sharedUseCaseIds.push(shared.id)
    const asked = found(questions, DEMO_SHARED_USE_CASE.questions)
    if (asked.length > 0) await db.insert(demoUseCaseLinks).values(asked.map((questionId, i) => ({ useCaseId: shared.id, position: i, questionId })))
    await db.insert(demoSteps).values(DEMO_SHARED_USE_CASE.steps.map((st, i) => ({
      productId: null, useCaseId: shared.id, position: Number(stepCount?.count ?? 0) + i, title: st.title, durationMinutes: st.minutes,
      role: 'core' as const, icon: st.icon, talkTrack: st.talk, doSteps: st.doSteps.map(([action, nav, tip]) => ({ action, nav, tip })),
      keyPoints: st.keyPoints, why: st.why, checkIn: st.checkIn,
      createdBy: adminUserId, approvedAt: now, approvedBy: adminUserId, updatedBy: adminUserId,
    })))
  }

  const ownProduct = productIdByName.get(DEMO_USER_CREATED_USE_CASE.product)
  if (contributorId && ownProduct) {
    const position = DEMO_USE_CASE_FIXTURES.filter((f) => f.product === DEMO_USER_CREATED_USE_CASE.product).length
    await db.insert(demoUseCases).values({
      productId: ownProduct, position, title: DEMO_USER_CREATED_USE_CASE.title, goal: DEMO_USER_CREATED_USE_CASE.goal,
      successSignal: DEMO_USER_CREATED_USE_CASE.successSignal, createdBy: contributorId, updatedBy: contributorId, approvedAt: null, approvedBy: null,
    })
  }
  return { added, sharedUseCaseIds }
}
