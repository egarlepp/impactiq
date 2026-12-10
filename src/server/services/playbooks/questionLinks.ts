import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { ALL_PRODUCTS_ID } from '../../../shared/demoContent.js'
import { db } from '../../db/index.js'
import { demoQuestionLinks, demoSteps, demoUseCaseLinks, demoUseCases, products } from '../../../../drizzle/schema.js'
import { cleanQuestionAsks, type AskTargetProduct, type QuestionAsk } from '../../../shared/demoQuestionLinks.js'
import { USE_CASE_PICKS_MAX } from '../../../shared/demoUseCases.js'

// Ask During (src/shared/demoQuestionLinks.ts): where a question is asked. A Discovery Question's
// ties are all rows of demo_question_links. An Open-Ended Question's tie to a whole use case is the
// use case's own pick (demo_use_case_links.question_id), so the Use Case editor and the question's
// form show the same thing; only its ties to single steps are rows of demo_question_links.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** The products a question may be tied in: every product (`null`), or the ones listed. */
export type AskScope = readonly string[] | null

function group(rows: readonly { questionId: string | null; ask: QuestionAsk }[]): Map<string, QuestionAsk[]> {
  const out = new Map<string, QuestionAsk[]>()
  for (const r of rows) {
    if (r.questionId === null) continue
    out.set(r.questionId, [...(out.get(r.questionId) ?? []), r.ask])
  }
  for (const [id, asks] of out) out.set(id, cleanQuestionAsks(asks))
  return out
}

/** A link row as a place: a step's use case is the one the step is in now; a step in no use case is tied to nothing. */
function placeOf(row: { useCaseId: string | null; stepId: string | null; stepUseCaseId: string | null }): QuestionAsk | null {
  if (row.stepId !== null) return row.stepUseCaseId === null ? null : { useCaseId: row.stepUseCaseId, stepId: row.stepId }
  return row.useCaseId === null ? null : { useCaseId: row.useCaseId, stepId: null }
}

/** Where each Discovery Question is asked. A question tied to nothing has no entry. */
export async function asksForDiscovery(questionIds: readonly string[]): Promise<Map<string, QuestionAsk[]>> {
  if (questionIds.length === 0) return new Map()
  const rows = await db.select({
    questionId: demoQuestionLinks.discoveryQuestionId, useCaseId: demoQuestionLinks.useCaseId, stepId: demoQuestionLinks.stepId, stepUseCaseId: demoSteps.useCaseId,
  }).from(demoQuestionLinks)
    .leftJoin(demoSteps, eq(demoSteps.id, demoQuestionLinks.stepId))
    .where(inArray(demoQuestionLinks.discoveryQuestionId, [...questionIds]))
    .orderBy(asc(demoQuestionLinks.id))
  return group(rows.flatMap((r) => { const ask = placeOf(r); return ask ? [{ questionId: r.questionId, ask }] : [] }))
}

/** Where each Open-Ended Question is asked: the use cases that picked it, and the single steps it is tied to. */
export async function asksForOpen(questionIds: readonly string[]): Promise<Map<string, QuestionAsk[]>> {
  if (questionIds.length === 0) return new Map()
  const ids = [...questionIds]
  const [whole, steps] = await Promise.all([
    db.select({ questionId: demoUseCaseLinks.questionId, useCaseId: demoUseCaseLinks.useCaseId }).from(demoUseCaseLinks)
      .where(inArray(demoUseCaseLinks.questionId, ids)).orderBy(asc(demoUseCaseLinks.id)),
    db.select({ questionId: demoQuestionLinks.openQuestionId, stepId: demoQuestionLinks.stepId, stepUseCaseId: demoSteps.useCaseId }).from(demoQuestionLinks)
      .innerJoin(demoSteps, eq(demoSteps.id, demoQuestionLinks.stepId))
      .where(inArray(demoQuestionLinks.openQuestionId, ids)).orderBy(asc(demoQuestionLinks.id)),
  ])
  return group([
    ...whole.map((r) => ({ questionId: r.questionId, ask: { useCaseId: r.useCaseId, stepId: null } })),
    ...steps.flatMap((r) => (r.stepUseCaseId === null || r.stepId === null ? [] : [{ questionId: r.questionId, ask: { useCaseId: r.stepUseCaseId, stepId: r.stepId } }])),
  ])
}

/** Every product's use cases with their steps, in order, for the Ask During picker. Products with no use case are left out. */
export async function askTargets(): Promise<AskTargetProduct[]> {
  const [productRows, useCaseRows, stepRows] = await Promise.all([
    db.select({ id: products.id, name: products.name }).from(products).orderBy(asc(sql`lower(${products.name})`)),
    db.select({ id: demoUseCases.id, productId: demoUseCases.productId, title: demoUseCases.title }).from(demoUseCases)
      .orderBy(asc(demoUseCases.position), asc(demoUseCases.createdAt)),
    db.select({ id: demoSteps.id, useCaseId: demoSteps.useCaseId, title: demoSteps.title }).from(demoSteps)
      .where(isNotNull(demoSteps.useCaseId)).orderBy(asc(demoSteps.position), asc(demoSteps.createdAt)),
  ])
  const useCasesOf = (productId: string | null) => useCaseRows.filter((u) => u.productId === productId).map((u) => ({
    id: u.id, title: u.title, steps: stepRows.filter((s) => s.useCaseId === u.id).map((s) => ({ id: s.id, title: s.title })),
  }))
  // The use cases kept for All products (v1.585.0) come first, under ALL_PRODUCTS_ID with no name: the picker words it.
  return [
    { productId: ALL_PRODUCTS_ID, productName: '', useCases: useCasesOf(null) },
    ...productRows.map((p) => ({ productId: p.id, productName: p.name, useCases: useCasesOf(p.id) })),
  ].filter((p) => p.useCases.length > 0)
}

/**
 * The places a save asks for, checked: each use case exists and is one of the scope's products (a use case kept for All products takes only a question for every product),
 * and each step is in the use case named with it. Null when any is not, so the save is refused
 * rather than keeping part of it. Read before the save's transaction opens.
 */
export async function checkedAsks(wanted: readonly QuestionAsk[], scope: AskScope): Promise<QuestionAsk[] | null> {
  const asks = cleanQuestionAsks(wanted)
  if (asks.length === 0) return []
  const useCaseIds = [...new Set(asks.map((a) => a.useCaseId))]
  const stepIds = asks.flatMap((a) => (a.stepId === null ? [] : [a.stepId]))
  const [useCaseRows, stepRows] = await Promise.all([
    db.select({ id: demoUseCases.id, productId: demoUseCases.productId }).from(demoUseCases).where(inArray(demoUseCases.id, useCaseIds)),
    stepIds.length === 0 ? [] : db.select({ id: demoSteps.id, useCaseId: demoSteps.useCaseId }).from(demoSteps).where(inArray(demoSteps.id, stepIds)),
  ])
  const productOf = new Map(useCaseRows.map((u) => [u.id, u.productId]))
  const useCaseOf = new Map(stepRows.map((s) => [s.id, s.useCaseId]))
  for (const a of asks) {
    const productId = productOf.get(a.useCaseId)
    // A use case kept for All products (null) is told in every demo, so only a question for every product is tied to it.
    if (productId === undefined || (scope !== null && (productId === null || !scope.includes(productId)))) return null
    if (a.stepId !== null && useCaseOf.get(a.stepId) !== a.useCaseId) return null
  }
  return asks
}

/** Replaces where a Discovery Question is asked. */
export async function writeDiscoveryAsks(tx: Tx, questionId: string, asks: readonly QuestionAsk[]): Promise<void> {
  await tx.delete(demoQuestionLinks).where(eq(demoQuestionLinks.discoveryQuestionId, questionId))
  if (asks.length === 0) return
  await tx.insert(demoQuestionLinks).values(asks.map((a) => (
    a.stepId === null ? { discoveryQuestionId: questionId, useCaseId: a.useCaseId } : { discoveryQuestionId: questionId, stepId: a.stepId }
  )))
}

/**
 * The use cases an Open-Ended Question would newly be picked by that already hold as many questions
 * as a use case takes. Read before the save's transaction opens; a save that names one is refused.
 */
export async function fullUseCasesFor(questionId: string | null, asks: readonly QuestionAsk[]): Promise<string[]> {
  const wanted = [...new Set(asks.filter((a) => a.stepId === null).map((a) => a.useCaseId))]
  if (wanted.length === 0) return []
  const rows = await db.select({ useCaseId: demoUseCaseLinks.useCaseId, questionId: demoUseCaseLinks.questionId }).from(demoUseCaseLinks)
    .where(and(inArray(demoUseCaseLinks.useCaseId, wanted), isNotNull(demoUseCaseLinks.questionId)))
  return wanted.filter((id) => {
    const mine = rows.filter((r) => r.useCaseId === id)
    return !mine.some((r) => r.questionId === questionId) && mine.length >= USE_CASE_PICKS_MAX
  })
}

/**
 * Replaces where an Open-Ended Question is asked. Whole use cases are the use cases' own picks:
 * one it is no longer tied to drops the pick, a new one gets the pick after the use case's others.
 * Single steps are rows of demo_question_links.
 */
export async function writeOpenAsks(tx: Tx, questionId: string, asks: readonly QuestionAsk[]): Promise<void> {
  const whole = new Set(asks.filter((a) => a.stepId === null).map((a) => a.useCaseId))
  const have = await tx.select({ id: demoUseCaseLinks.id, useCaseId: demoUseCaseLinks.useCaseId }).from(demoUseCaseLinks).where(eq(demoUseCaseLinks.questionId, questionId))
  const gone = have.filter((h) => !whole.has(h.useCaseId)).map((h) => h.id)
  if (gone.length > 0) await tx.delete(demoUseCaseLinks).where(inArray(demoUseCaseLinks.id, gone))
  const kept = new Set(have.map((h) => h.useCaseId))
  for (const useCaseId of whole) {
    if (kept.has(useCaseId)) continue
    const [last] = await tx.select({ position: sql<number | null>`max(${demoUseCaseLinks.position})` }).from(demoUseCaseLinks).where(eq(demoUseCaseLinks.useCaseId, useCaseId))
    await tx.insert(demoUseCaseLinks).values({ useCaseId, questionId, position: Number(last?.position ?? -1) + 1 })
  }
  await tx.delete(demoQuestionLinks).where(eq(demoQuestionLinks.openQuestionId, questionId))
  const steps = asks.flatMap((a) => (a.stepId === null ? [] : [a.stepId]))
  if (steps.length > 0) await tx.insert(demoQuestionLinks).values(steps.map((stepId) => ({ openQuestionId: questionId, stepId })))
}

/**
 * The approved, still offered Open-Ended Questions tied to single steps of the given use cases,
 * for the presenter view. `offered` says whether a question is one the use case's product may use.
 */
export async function stepQuestionsFor(
  useCases: readonly { id: string; productId: string | null }[],
  questions: readonly { id: string; question: string; allProducts: boolean; productIds: readonly string[] }[],
): Promise<Map<string, { id: string; question: string; stepId: string }[]>> {
  const out = new Map<string, { id: string; question: string; stepId: string }[]>()
  if (useCases.length === 0 || questions.length === 0) return out
  const rows = await db.select({ questionId: demoQuestionLinks.openQuestionId, stepId: demoSteps.id, useCaseId: demoSteps.useCaseId }).from(demoQuestionLinks)
    .innerJoin(demoSteps, eq(demoSteps.id, demoQuestionLinks.stepId))
    .where(and(isNotNull(demoQuestionLinks.openQuestionId), inArray(demoSteps.useCaseId, useCases.map((u) => u.id))))
    .orderBy(asc(demoSteps.position), asc(demoQuestionLinks.id))
  const byId = new Map(questions.map((q) => [q.id, q]))
  const productOf = new Map(useCases.map((u) => [u.id, u.productId]))
  for (const r of rows) {
    const q = r.questionId === null ? undefined : byId.get(r.questionId)
    const productId = r.useCaseId === null ? undefined : productOf.get(r.useCaseId)
    if (!q || r.useCaseId === null || productId === undefined) continue
    if (!q.allProducts && (productId === null || !q.productIds.includes(productId))) continue
    out.set(r.useCaseId, [...(out.get(r.useCaseId) ?? []), { id: q.id, question: q.question, stepId: r.stepId }])
  }
  return out
}
