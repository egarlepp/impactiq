import { inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  demoOpenQuestionProducts, demoOpenQuestions, demoOutcomes, demoPains, demoStories, demoStoryProducts,
  demoValueStatementLinks, demoValueStatementProducts, demoValueStatements,
} from '../../../../drizzle/schema.js'
import type { ExpectedOutcomeKey } from '../../../shared/demoRecord.js'
import type { ValueKind } from '../../../shared/demoScriptLibrary.js'

// Demo Data for the script libraries (v1.543.0): Open-Ended Questions, Value
// Statements and Stories for the four sample products. Fictional throughout: no
// real customer, product or vendor is named. Rows are removed by the ids
// recorded in system_settings.demo_content_seed (demoContentFixtures.ts); a row
// an admin already had with the same text is left alone and never recorded.

type Products = string[] | 'all'

export const DEMO_OPEN_QUESTION_FIXTURES: { group: string; question: string; products: Products }[] = [
  { group: 'First reactions', question: 'What stands out the most so far?', products: 'all' },
  { group: 'First reactions', question: 'Is there anything you would want to change?', products: 'all' },
  { group: 'Compared with today', question: 'How is this better or worse than what you do today?', products: 'all' },
  { group: 'Compared with today', question: 'What problem or problems would this solve?', products: 'all' },
  { group: 'Use and impact', question: 'How would this impact your team or organization?', products: 'all' },
  { group: 'Use and impact', question: 'How would you use this feature, and how often?', products: 'all' },
  { group: 'Use and impact', question: 'What could you do with this data that you cannot do now?', products: ['Analytics'] },
  { group: 'Use and impact', question: 'Which of your systems would you connect first?', products: ['Integrations Hub'] },
]

export const DEMO_VALUE_STATEMENT_FIXTURES: { kind: ValueKind; statement: string; products: Products; pains: string[]; outcomes: ExpectedOutcomeKey[]; addedOutcomes?: string[] }[] = [
  {
    kind: 'business', products: 'all',
    statement: 'One place to work means less time lost moving between tools and fewer things dropped on the way.',
    pains: ['Too many tools that do not talk to each other'], outcomes: ['evaluation', 'decision'],
  },
  {
    kind: 'business', products: ['Core Platform'],
    statement: 'Every request has a named owner and a due date, so nothing waits in a shared inbox.',
    pains: ['No clear owner for requests'], outcomes: ['evaluation'], addedOutcomes: ['Agreement on success criteria'],
  },
  {
    kind: 'technology', products: ['Core Platform'],
    statement: 'Process changes are made in a visual editor by the team that owns the process, with no code release.',
    pains: ['Every process change needs a developer'], outcomes: ['deep_dive'],
  },
  {
    kind: 'business', products: ['Analytics'],
    statement: 'The monthly report builds itself, so the reporting team spends the first week of the month on answers instead of spreadsheets.',
    pains: ['Monthly reporting is built by hand'], outcomes: ['evaluation'], addedOutcomes: ['A workshop with the reporting team'],
  },
  {
    kind: 'technology', products: ['Analytics'],
    statement: 'Every number on a dashboard opens to the rows behind it, so a change can be traced in two clicks.',
    pains: ['Leaders cannot see why a number moved'], outcomes: ['deep_dive'],
  },
  {
    kind: 'technology', products: ['Integrations Hub'],
    statement: 'A failed sync raises an alert with the record and the reason, before a customer notices.',
    pains: ['Sync failures are found by customers'], outcomes: ['evaluation'],
  },
  {
    kind: 'business', products: ['Security Add-on'],
    statement: 'Access ends the day someone leaves, and the review that proves it is ready for the auditor.',
    pains: ['Leavers keep access for too long', 'Audit findings on access reviews'], outcomes: ['security_review'],
  },
]

export const DEMO_STORY_FIXTURES: { title: string; customerProfile: string; situation: string; approach: string; result: string; products: Products }[] = [
  {
    title: 'Month-end in two days instead of eight', products: ['Analytics'],
    customerProfile: 'A regional distributor, about 900 people',
    situation: 'Three analysts spent the first eight working days of every month copying figures between spreadsheets. Leaders saw the numbers after the decisions were made.',
    approach: 'They connected the two systems that held the figures and rebuilt the monthly pack as one dashboard, checked side by side with the old pack for one month.',
    result: 'The pack is ready on day two. The analysts now spend that week explaining what moved and why.',
  },
  {
    title: 'No more requests lost in a shared inbox', products: ['Core Platform'],
    customerProfile: 'A services firm with five regional offices',
    situation: 'Requests arrived by email to a shared inbox. Nobody could say who had picked one up, and the same request was often answered twice or not at all.',
    approach: 'Each request type got an owner, a due date and a short checklist. The team started with the two types that caused the most complaints.',
    result: 'Late requests dropped by more than half in the first quarter, and the weekly review meeting was cut from an hour to twenty minutes.',
  },
  {
    title: 'An access review the auditor accepted first time', products: ['Security Add-on', 'Core Platform'],
    customerProfile: 'A financial services company, regulated, about 2,500 people',
    situation: 'The previous audit found accounts still active months after people had left. The review was a spreadsheet sent to managers twice a year.',
    approach: 'Leaver accounts are closed from the HR feed, and managers confirm access in the product every quarter with one click per person.',
    result: 'The next audit closed the finding with no follow-up questions.',
  },
  {
    title: 'Starting small and proving it', products: 'all',
    customerProfile: 'A mid-sized manufacturer',
    situation: 'An earlier roll-out of another tool had failed because it tried to change everything at once, and the team was wary of a second attempt.',
    approach: 'They picked one team and one process, agreed what success would look like after thirty days, and reviewed it together.',
    result: 'The pilot team asked to keep it, and two more teams joined the following month.',
  },
]

/** A contributor's own items, waiting for approval, so each page has a User Created group. */
export const DEMO_USER_CREATED_OPEN_QUESTION = { group: 'Use and impact', question: 'Who else on your team should see this?', product: 'Core Platform' }
export const DEMO_USER_CREATED_VALUE_STATEMENT = { kind: 'business' as ValueKind, statement: 'New team members are productive in their first week because the steps are in the product, not in someone\'s head.', product: 'Core Platform' }
export const DEMO_USER_CREATED_STORY = {
  title: 'A hand-over that took an afternoon', product: 'Integrations Hub',
  customerProfile: 'A logistics company',
  situation: 'The one person who understood the nightly data transfer was leaving.',
  approach: 'The transfer was rebuilt as a monitored connection with its steps written down.',
  result: 'The hand-over took one afternoon instead of the planned two weeks.',
}

export interface ScriptLibrarySeedIds {
  openQuestionIds: string[]
  valueStatementIds: string[]
  storyIds: string[]
}

/** Adds the sample library items. `scope` answers the product ids for a fixture, or null when one of its products is not a demo product. */
export async function seedScriptLibraries(opts: {
  adminUserId: string
  productIdByName: ReadonlyMap<string, string>
  scope: (names: Products) => string[] | null
  /** A sample contributor for the unapproved items; null adds none. */
  contributorId: string | null
}): Promise<ScriptLibrarySeedIds> {
  const { adminUserId, scope, contributorId } = opts
  const out: ScriptLibrarySeedIds = { openQuestionIds: [], valueStatementIds: [], storyIds: [] }
  const key = (s: string) => s.trim().toLowerCase()
  const waiting = { approvedAt: null, approvedBy: null }
  const own = (product: string): string[] | null => (contributorId ? scope([product]) : null)

  // Open-Ended Questions: a millisecond apart, so each heading keeps the order written here.
  const haveQuestions = new Set((await db.select({ question: demoOpenQuestions.question }).from(demoOpenQuestions)).map((r) => key(r.question)))
  const start = Date.now()
  const addQuestion = async (q: { group: string; question: string }, productIds: string[], n: number, extra: object) => {
    if (haveQuestions.has(key(q.question))) return
    const [row] = await db.insert(demoOpenQuestions).values({
      question: q.question, groupLabel: q.group, allProducts: productIds.length === 0, updatedBy: adminUserId, createdAt: new Date(start + n), ...extra,
    }).returning({ id: demoOpenQuestions.id })
    if (!row) return
    out.openQuestionIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoOpenQuestionProducts).values(productIds.map((productId) => ({ questionId: row.id, productId })))
  }
  for (const [n, q] of DEMO_OPEN_QUESTION_FIXTURES.entries()) {
    const productIds = scope(q.products)
    if (productIds) await addQuestion(q, productIds, n, {})
  }
  const ownQuestion = own(DEMO_USER_CREATED_OPEN_QUESTION.product)
  if (ownQuestion) await addQuestion(DEMO_USER_CREATED_OPEN_QUESTION, ownQuestion, DEMO_OPEN_QUESTION_FIXTURES.length, { updatedBy: contributorId, createdBy: contributorId, ...waiting })

  // Value Statements, tied to pains and added outcomes by their wording.
  const painLabels = [...new Set(DEMO_VALUE_STATEMENT_FIXTURES.flatMap((v) => v.pains))]
  const outcomeLabels = [...new Set(DEMO_VALUE_STATEMENT_FIXTURES.flatMap((v) => v.addedOutcomes ?? []))]
  const [pains, outcomes] = await Promise.all([
    db.select({ id: demoPains.id, label: demoPains.label }).from(demoPains).where(inArray(demoPains.label, painLabels)),
    outcomeLabels.length === 0 ? [] : db.select({ id: demoOutcomes.id, label: demoOutcomes.label }).from(demoOutcomes).where(inArray(demoOutcomes.label, outcomeLabels)),
  ])
  const painId = new Map(pains.map((p) => [p.label, p.id]))
  const outcomeId = new Map(outcomes.map((o) => [o.label, o.id]))
  const haveValues = new Set((await db.select({ statement: demoValueStatements.statement }).from(demoValueStatements)).map((r) => key(r.statement)))
  const addValue = async (v: { kind: ValueKind; statement: string }, productIds: string[], links: (typeof demoValueStatementLinks.$inferInsert)[], extra: object) => {
    if (haveValues.has(key(v.statement))) return
    const [row] = await db.insert(demoValueStatements).values({
      statement: v.statement, kind: v.kind, allProducts: productIds.length === 0, updatedBy: adminUserId, ...extra,
    }).returning({ id: demoValueStatements.id })
    if (!row) return
    out.valueStatementIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoValueStatementProducts).values(productIds.map((productId) => ({ valueId: row.id, productId })))
    if (links.length > 0) await db.insert(demoValueStatementLinks).values(links.map((l) => ({ ...l, valueId: row.id })))
  }
  for (const v of DEMO_VALUE_STATEMENT_FIXTURES) {
    const productIds = scope(v.products)
    if (!productIds) continue
    await addValue(v, productIds, [
      ...v.pains.flatMap((label) => { const id = painId.get(label); return id ? [{ valueId: '', painId: id }] : [] }),
      ...(v.addedOutcomes ?? []).flatMap((label) => { const id = outcomeId.get(label); return id ? [{ valueId: '', outcomeId: id }] : [] }),
      ...v.outcomes.map((outcomeKey) => ({ valueId: '', outcomeKey })),
    ], {})
  }
  const ownValue = own(DEMO_USER_CREATED_VALUE_STATEMENT.product)
  if (ownValue) await addValue(DEMO_USER_CREATED_VALUE_STATEMENT, ownValue, [], { updatedBy: contributorId, createdBy: contributorId, ...waiting })

  // Stories.
  const haveStories = new Set((await db.select({ title: demoStories.title }).from(demoStories)).map((r) => key(r.title)))
  const addStory = async (s: { title: string; customerProfile: string; situation: string; approach: string; result: string }, productIds: string[], extra: object) => {
    if (haveStories.has(key(s.title))) return
    const [row] = await db.insert(demoStories).values({
      title: s.title, customerProfile: s.customerProfile, situation: s.situation, approach: s.approach, result: s.result,
      allProducts: productIds.length === 0, updatedBy: adminUserId, ...extra,
    }).returning({ id: demoStories.id })
    if (!row) return
    out.storyIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoStoryProducts).values(productIds.map((productId) => ({ storyId: row.id, productId })))
  }
  for (const s of DEMO_STORY_FIXTURES) {
    const productIds = scope(s.products)
    if (productIds) await addStory(s, productIds, {})
  }
  const ownStory = own(DEMO_USER_CREATED_STORY.product)
  if (ownStory) await addStory(DEMO_USER_CREATED_STORY, ownStory, { updatedBy: contributorId, createdBy: contributorId, ...waiting })

  return out
}

/** Removes exactly the rows the seed recorded. */
export async function removeScriptLibraries(seed: Partial<ScriptLibrarySeedIds>): Promise<void> {
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const questionIds = list(seed.openQuestionIds)
  const valueIds = list(seed.valueStatementIds)
  const storyIds = list(seed.storyIds)
  if (questionIds.length > 0) await db.delete(demoOpenQuestions).where(inArray(demoOpenQuestions.id, questionIds))
  if (valueIds.length > 0) await db.delete(demoValueStatements).where(inArray(demoValueStatements.id, valueIds))
  if (storyIds.length > 0) await db.delete(demoStories).where(inArray(demoStories.id, storyIds))
}
