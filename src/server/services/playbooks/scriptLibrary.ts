import { asc, inArray, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  demoOpenQuestionProducts, demoOpenQuestions, demoOutcomes, demoPains, demoStories, demoStoryProducts,
  demoValueStatementLinks, demoValueStatementProducts, demoValueStatements,
} from '../../../../drizzle/schema.js'
import { productIdsByItem } from './productLinks.js'
import { EXPECTED_OUTCOME_KEYS } from '../../../shared/demoRecord.js'
import { isValueKind, type DemoOpenQuestion, type DemoStory, type DemoValueStatement } from '../../../shared/demoScriptLibrary.js'

// Script libraries (src/shared/demoScriptLibrary.ts): rows shaped the way the
// Playbooks pages and the Demo Library read them, and the approved content for
// anything outside Playbooks.

type OpenQuestionRow = typeof demoOpenQuestions.$inferSelect
type ValueStatementRow = typeof demoValueStatements.$inferSelect
type StoryRow = typeof demoStories.$inferSelect

export async function shapeOpenQuestions(rows: OpenQuestionRow[]): Promise<DemoOpenQuestion[]> {
  const byItem = await productIdsByItem(demoOpenQuestionProducts, demoOpenQuestionProducts.questionId, rows.map((r) => r.id))
  return rows.map((r) => ({
    id: r.id,
    question: r.question,
    groupLabel: r.groupLabel,
    allProducts: r.allProducts,
    productIds: r.allProducts ? [] : byItem.get(r.id) ?? [],
    updatedAt: r.updatedAt.toISOString(),
  }))
}

export async function shapeValueStatements(rows: ValueStatementRow[]): Promise<DemoValueStatement[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const [byItem, linkRows] = await Promise.all([
    productIdsByItem(demoValueStatementProducts, demoValueStatementProducts.valueId, ids),
    db.select().from(demoValueStatementLinks).where(inArray(demoValueStatementLinks.valueId, ids)),
  ])
  return rows.map((r) => {
    const mine = linkRows.filter((l) => l.valueId === r.id)
    const keys = mine.map((l) => l.outcomeKey)
    return {
      id: r.id,
      statement: r.statement,
      kind: isValueKind(r.kind) ? r.kind : 'business',
      painIds: mine.flatMap((l) => (l.painId ? [l.painId] : [])),
      // Built-in outcomes in their own order, whatever order they were saved in.
      outcomeKeys: EXPECTED_OUTCOME_KEYS.filter((k) => keys.includes(k)),
      outcomeIds: mine.flatMap((l) => (l.outcomeId ? [l.outcomeId] : [])),
      allProducts: r.allProducts,
      productIds: r.allProducts ? [] : byItem.get(r.id) ?? [],
      updatedAt: r.updatedAt.toISOString(),
    }
  })
}

export async function shapeStories(rows: StoryRow[]): Promise<DemoStory[]> {
  const byItem = await productIdsByItem(demoStoryProducts, demoStoryProducts.storyId, rows.map((r) => r.id))
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    customerProfile: r.customerProfile,
    situation: r.situation,
    approach: r.approach,
    result: r.result,
    allProducts: r.allProducts,
    productIds: r.allProducts ? [] : byItem.get(r.id) ?? [],
    updatedAt: r.updatedAt.toISOString(),
  }))
}

/** A value statement with the wording of what it is tied to, for readers outside Playbooks. */
export interface ValueStatementWithLabels extends DemoValueStatement {
  painLabels: string[]
  /** Added outcomes only; built-in ones are `outcomeKeys`, worded by the reader's language. */
  outcomeLabels: string[]
}

export interface ApprovedScriptLibrary {
  openQuestions: DemoOpenQuestion[]
  valueStatements: ValueStatementWithLabels[]
  stories: DemoStory[]
}

/** Every approved item of the three libraries. Value statements name only approved pains and outcomes. */
export async function approvedScriptLibrary(): Promise<ApprovedScriptLibrary> {
  const [questions, values, stories, pains, outcomes] = await Promise.all([
    db.select().from(demoOpenQuestions).where(isNotNull(demoOpenQuestions.approvedAt))
      .orderBy(asc(sql`lower(${demoOpenQuestions.groupLabel})`), asc(demoOpenQuestions.createdAt), asc(demoOpenQuestions.id)),
    db.select().from(demoValueStatements).where(isNotNull(demoValueStatements.approvedAt))
      .orderBy(asc(demoValueStatements.kind), asc(sql`lower(${demoValueStatements.statement})`)),
    db.select().from(demoStories).where(isNotNull(demoStories.approvedAt)).orderBy(asc(sql`lower(${demoStories.title})`)),
    db.select({ id: demoPains.id, label: demoPains.label }).from(demoPains).where(isNotNull(demoPains.approvedAt)),
    db.select({ id: demoOutcomes.id, label: demoOutcomes.label }).from(demoOutcomes).where(isNotNull(demoOutcomes.approvedAt)),
  ])
  const painLabel = new Map(pains.map((p) => [p.id, p.label]))
  const outcomeLabel = new Map(outcomes.map((o) => [o.id, o.label]))
  const labels = (ids: readonly string[], from: Map<string, string>) => ids.flatMap((id) => { const l = from.get(id); return l === undefined ? [] : [l] })
  const [openQuestions, shapedValues, shapedStories] = await Promise.all([shapeOpenQuestions(questions), shapeValueStatements(values), shapeStories(stories)])
  return {
    openQuestions,
    valueStatements: shapedValues.map((v) => ({ ...v, painLabels: labels(v.painIds, painLabel), outcomeLabels: labels(v.outcomeIds, outcomeLabel) })),
    stories: shapedStories,
  }
}
