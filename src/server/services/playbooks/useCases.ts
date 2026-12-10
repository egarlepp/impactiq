import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoOutcomes, demoSteps, demoUseCaseLinks, demoUseCases } from '../../../../drizzle/schema.js'
import { EXPECTED_OUTCOME_KEYS } from '../../../shared/demoRecord.js'
import { pickForUseCase, scriptHasContent, stepsInUseCaseOrder, type DemoPlanUseCase, type DemoUseCase, type DemoUseCaseScript } from '../../../shared/demoUseCases.js'
import { scriptedUseCaseIds, type DemoScriptItem, type DemoScriptUseCase } from '../../../shared/demoScript.js'
import { approvedScriptLibrary } from './scriptLibrary.js'
import { stepQuestionsFor } from './questionLinks.js'

// Use Cases (src/shared/demoUseCases.ts): rows shaped the way the Playbooks
// page and the Demo Library read them, and the one rule that keeps a product's
// steps in use case order.

type UseCaseRow = typeof demoUseCases.$inferSelect
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export async function shapeUseCases(rows: UseCaseRow[]): Promise<DemoUseCase[]> {
  if (rows.length === 0) return []
  const links = await db.select().from(demoUseCaseLinks)
    .where(inArray(demoUseCaseLinks.useCaseId, rows.map((r) => r.id)))
    .orderBy(asc(demoUseCaseLinks.position), asc(demoUseCaseLinks.id))
  return rows.map((r) => {
    const mine = links.filter((l) => l.useCaseId === r.id)
    const keys = mine.map((l) => l.outcomeKey)
    const ids = (pick: (l: (typeof mine)[number]) => string | null) => mine.flatMap((l) => { const id = pick(l); return id ? [id] : [] })
    return {
      id: r.id,
      productId: r.productId,
      position: r.position,
      title: r.title,
      goal: r.goal,
      successSignal: r.successSignal,
      // Built-in outcomes in their own order, whatever order they were saved in.
      outcomeKeys: EXPECTED_OUTCOME_KEYS.filter((k) => keys.includes(k)),
      outcomeIds: ids((l) => l.outcomeId),
      valueIds: ids((l) => l.valueId),
      storyIds: ids((l) => l.storyId),
      questionIds: ids((l) => l.questionId),
      updatedAt: r.updatedAt.toISOString(),
    }
  })
}

/** A product's id, or null for the list kept for All products (v1.585.0). */
export type UseCaseScope = string | null

export const inUseCaseScope = (column: typeof demoUseCases.productId | typeof demoSteps.productId, productId: UseCaseScope) =>
  (productId === null ? isNull(column) : eq(column, productId))

/** The use cases told in a demo of these products: theirs, and the ones kept for All products. */
const offeredFor = (productIds: readonly string[]) => or(inArray(demoUseCases.productId, [...productIds]), isNull(demoUseCases.productId))
/** The All products list before any product's. */
const sharedFirst = sql`(${demoUseCases.productId} is not null)`

/** The approved steps a demo of these products draws on: the products' own and the ones kept for All products. */
export function stepsOfferedFor(productIds: readonly string[]) {
  return and(or(inArray(demoSteps.productId, [...productIds]), isNull(demoSteps.productId)), isNotNull(demoSteps.approvedAt))
}

/**
 * Approved use cases told in a demo of the given products, for readers outside Playbooks: the ones kept for All
 * products first, then each product's, in order.
 */
export async function approvedUseCases(productIds: readonly string[]): Promise<DemoUseCase[]> {
  if (productIds.length === 0) return []
  const rows = await db.select().from(demoUseCases)
    .where(and(offeredFor(productIds), isNotNull(demoUseCases.approvedAt)))
    .orderBy(sharedFirst, asc(demoUseCases.productId), asc(demoUseCases.position), asc(demoUseCases.createdAt))
  return shapeUseCases(rows)
}

/**
 * The approved use cases a demo's steps belong to, as the screens that list those steps name them (v1.567.0):
 * title, goal and success signal only, in product then position order. A step whose use case is not approved
 * yet is listed under no use case.
 */
export async function planUseCases(productIds: readonly string[]): Promise<DemoPlanUseCase[]> {
  if (productIds.length === 0) return []
  return db.select({
    id: demoUseCases.id, productId: demoUseCases.productId, title: demoUseCases.title, goal: demoUseCases.goal, successSignal: demoUseCases.successSignal,
  }).from(demoUseCases)
    .where(and(offeredFor(productIds), isNotNull(demoUseCases.approvedAt)))
    .orderBy(sharedFirst, asc(demoUseCases.productId), asc(demoUseCases.position), asc(demoUseCases.createdAt))
}

/**
 * The script behind each approved use case of the given products (v1.568.0), for the presenter view: what the use
 * case picked from the approved libraries. A use case that picked nothing still on offer is left out. For a demo
 * that follows a script (v1.585.0) only the use cases the script picked are sent, in its order: the use case an
 * opening or closing step comes from is not part of the demo unless it was picked.
 */
export async function useCaseScripts(productIds: readonly string[], script: readonly DemoScriptItem[] = []): Promise<DemoUseCaseScript[]> {
  const offered = await approvedUseCases(productIds)
  if (offered.length === 0) return []
  const picked = script.length === 0 ? null : scriptedUseCaseIds(script,
    await db.select({ useCaseId: demoSteps.useCaseId, role: demoSteps.role }).from(demoSteps).where(stepsOfferedFor(productIds)))
  const useCases = picked === null ? offered : picked.flatMap((id) => offered.filter((u) => u.id === id))
  if (useCases.length === 0) return []
  const library = await approvedScriptLibrary()
  // Open-ended questions tied to single steps (Ask During, v1.584.0), beside the ones each use case picked.
  const stepQuestions = await stepQuestionsFor(useCases, library.openQuestions)
  return useCases.map((u): DemoUseCaseScript => ({
    useCaseId: u.id,
    values: pickForUseCase(u.valueIds, library.valueStatements, u.productId).map((v) => ({ id: v.id, statement: v.statement, kind: v.kind })),
    stories: pickForUseCase(u.storyIds, library.stories, u.productId).map((s) => ({
      id: s.id, title: s.title, customerProfile: s.customerProfile, situation: s.situation, approach: s.approach, result: s.result,
    })),
    questions: pickForUseCase(u.questionIds, library.openQuestions, u.productId).map((q) => ({ id: q.id, question: q.question })),
    stepQuestions: stepQuestions.get(u.id) ?? [],
  })).filter(scriptHasContent)
}

/**
 * The approved use cases of the given products as Plan a Demo's script builder offers them (v1.570.0): what each
 * serves, the pains its value statements answer, and its script from the approved libraries. Product then
 * position order, like planUseCases.
 */
export async function scriptUseCasesFor(productIds: readonly string[]): Promise<DemoScriptUseCase[]> {
  const useCases = await approvedUseCases(productIds)
  if (useCases.length === 0) return []
  const [library, outcomeRows] = await Promise.all([
    approvedScriptLibrary(),
    db.select({ id: demoOutcomes.id, label: demoOutcomes.label }).from(demoOutcomes).where(isNotNull(demoOutcomes.approvedAt)),
  ])
  const outcomeLabel = new Map(outcomeRows.map((o) => [o.id, o.label]))
  return useCases.map((u): DemoScriptUseCase => {
    const values = pickForUseCase(u.valueIds, library.valueStatements, u.productId)
    return {
      id: u.id, productId: u.productId, title: u.title, goal: u.goal, successSignal: u.successSignal,
      outcomeKeys: u.outcomeKeys,
      outcomes: u.outcomeIds.flatMap((id) => { const label = outcomeLabel.get(id); return label === undefined ? [] : [{ id, label }] }),
      painIds: [...new Set(values.flatMap((v) => v.painIds))],
      values: values.map((v) => ({ id: v.id, statement: v.statement, kind: v.kind })),
      stories: pickForUseCase(u.storyIds, library.stories, u.productId).map((s) => ({
        id: s.id, title: s.title, customerProfile: s.customerProfile, situation: s.situation, approach: s.approach, result: s.result,
      })),
      questions: pickForUseCase(u.questionIds, library.openQuestions, u.productId).map((q) => ({ id: q.id, question: q.question })),
    }
  })
}

/**
 * Rewrites a product's step positions 0..n-1 so the steps run use case by use
 * case (stepsInUseCaseOrder). Called inside the transaction of anything that
 * adds, deletes, moves or reorders a step or a use case, so the plan builder
 * and every other reader can keep ordering steps by `position` alone.
 */
export async function regroupSteps(tx: Tx, productId: UseCaseScope): Promise<void> {
  const useCases = await tx.select({ id: demoUseCases.id }).from(demoUseCases)
    .where(inUseCaseScope(demoUseCases.productId, productId))
    .orderBy(asc(demoUseCases.position), asc(demoUseCases.createdAt))
  const steps = await tx.select({ id: demoSteps.id, useCaseId: demoSteps.useCaseId, position: demoSteps.position }).from(demoSteps)
    .where(inUseCaseScope(demoSteps.productId, productId))
    .orderBy(asc(demoSteps.position), asc(demoSteps.createdAt))
  const ordered = stepsInUseCaseOrder(steps, useCases.map((u) => u.id))
  for (const [index, step] of ordered.entries()) {
    if (step.position !== index) await tx.update(demoSteps).set({ position: index }).where(eq(demoSteps.id, step.id))
  }
}

/** Renumbers a product's use cases 0..n-1 after one was deleted. */
export async function closeUseCaseGaps(tx: Tx, productId: UseCaseScope): Promise<void> {
  const rows = await tx.select({ id: demoUseCases.id, position: demoUseCases.position }).from(demoUseCases)
    .where(inUseCaseScope(demoUseCases.productId, productId))
    .orderBy(asc(demoUseCases.position), asc(demoUseCases.createdAt))
  for (const [index, row] of rows.entries()) {
    if (row.position !== index) await tx.update(demoUseCases).set({ position: index }).where(eq(demoUseCases.id, row.id))
  }
}
