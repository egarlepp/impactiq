import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoRescueAnswerProducts, demoRescueAnswers, products } from '../../../../drizzle/schema.js'
import { requireAppAdmin } from '../../middleware/rbac.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import {
  DEMO_QUESTION_MAX, RESCUE_ANSWERS_MAX, RESCUE_ANSWER_MAX, RESCUE_KEYWORDS_MAX, RESCUE_KEYWORD_MAX, cleanRescueKeywords,
  type DemoRescueAnswer,
} from '../../../shared/demoContent.js'

// Admin → Demo Content → Rescue Me Answers (docs/demos.md, phase 2). Ready
// answers to questions that come up mid-demo, found by keyword
// (`searchRescueAnswers()` in shared/demoContent.ts). An answer is for every
// product (`allProducts`) or for the products it names; a save needs one or the
// other. Deleting a product never widens an answer to every product. App Admin
// only and refused while Demos is off. Not ordered: the list is sorted by question.
export const demoRescueRoutes = Router()

const gate = [requireAppAdmin, requireDemosEnabled]

const uuid = z.string().uuid()
const fields = {
  question: z.string().trim().min(1).max(DEMO_QUESTION_MAX),
  answer: z.string().trim().min(1).max(RESCUE_ANSWER_MAX),
  keywords: z.array(z.string().max(RESCUE_KEYWORD_MAX)).max(100),
  productIds: z.array(uuid).max(500),
}
const createSchema = z.object({
  question: fields.question,
  answer: fields.answer,
  keywords: fields.keywords.default([]),
  allProducts: z.boolean().default(true),
  productIds: fields.productIds.default([]),
})
// Who an answer is for changes as one thing: send `allProducts` with `productIds`, or neither.
const patchSchema = z.object({
  question: fields.question,
  answer: fields.answer,
  keywords: fields.keywords,
  scope: z.object({ allProducts: z.boolean(), productIds: fields.productIds }),
}).partial()

const invalid = { data: null, error: 'errors.demos.rescue_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.rescue_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }

type AnswerRow = typeof demoRescueAnswers.$inferSelect

async function withProducts(rows: AnswerRow[]): Promise<DemoRescueAnswer[]> {
  if (rows.length === 0) return []
  const links = await db.select().from(demoRescueAnswerProducts)
    .where(inArray(demoRescueAnswerProducts.answerId, rows.map((r) => r.id)))
  const byAnswer = new Map<string, string[]>()
  for (const link of links) byAnswer.set(link.answerId, [...(byAnswer.get(link.answerId) ?? []), link.productId])
  return rows.map((r) => ({
    id: r.id,
    question: r.question,
    answer: r.answer,
    keywords: r.keywords,
    allProducts: r.allProducts,
    productIds: r.allProducts ? [] : byAnswer.get(r.id) ?? [],
    updatedAt: r.updatedAt.toISOString(),
  }))
}

async function questionTaken(question: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${demoRescueAnswers.question}) = ${question.toLowerCase()}`
  const rows = await db.select({ id: demoRescueAnswers.id }).from(demoRescueAnswers)
    .where(exceptId ? and(same, ne(demoRescueAnswers.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

/**
 * The product ids to link: none for an answer for every product, else the
 * named ones without repeats. 'none' when it names no product, 'missing' when
 * one of them does not exist.
 */
async function scopeProductIds(allProducts: boolean, ids: readonly string[]): Promise<string[] | 'none' | 'missing'> {
  if (allProducts) return []
  const unique = [...new Set(ids)]
  if (unique.length === 0) return 'none'
  const found = await db.select({ id: products.id }).from(products).where(inArray(products.id, unique))
  return found.length === unique.length ? unique : 'missing'
}

demoRescueRoutes.get('/demo-rescue-answers', ...gate, async (_req, res) => {
  const rows = await db.select().from(demoRescueAnswers).orderBy(asc(sql`lower(${demoRescueAnswers.question})`))
  res.json({ data: await withProducts(rows), error: null, meta: {} })
})

demoRescueRoutes.post('/demo-rescue-answers', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { question, answer } = parsed.data
  const keywords = cleanRescueKeywords(parsed.data.keywords)
  if (keywords.length > RESCUE_KEYWORDS_MAX) { res.status(400).json(invalid); return }
  const { allProducts } = parsed.data
  const productIds = await scopeProductIds(allProducts, parsed.data.productIds)
  if (productIds === 'none') { res.status(400).json(invalid); return }
  if (productIds === 'missing') { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  if (await questionTaken(question)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoRescueAnswers)
  if (Number(stats?.count ?? 0) >= RESCUE_ANSWERS_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoRescueAnswers).values({ question, answer, keywords, allProducts, updatedBy: req.user!.id }).returning()
    if (productIds.length > 0) await tx.insert(demoRescueAnswerProducts).values(productIds.map((productId) => ({ answerId: row!.id, productId })))
    return row!
  })
  await logAudit(req, {
    action: 'demo_rescue.create',
    targetType: 'demo_rescue_answer',
    targetId: inserted.id,
    meta: { question: inserted.question, allProducts, products: productIds.length },
  })
  const [data] = await withProducts([inserted])
  res.status(201).json({ data, error: null, meta: {} })
})

demoRescueRoutes.patch('/demo-rescue-answers/:id', ...gate, async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const keywords = parsed.data.keywords === undefined ? undefined : cleanRescueKeywords(parsed.data.keywords)
  if (keywords && keywords.length > RESCUE_KEYWORDS_MAX) { res.status(400).json(invalid); return }
  const { scope } = parsed.data
  const productIds = scope === undefined ? undefined : await scopeProductIds(scope.allProducts, scope.productIds)
  if (productIds === 'none') { res.status(400).json(invalid); return }
  if (productIds === 'missing') { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  if (parsed.data.question !== undefined && await questionTaken(parsed.data.question, id.data)) { res.status(409).json(duplicate); return }
  const changes = definedEntries({ question: parsed.data.question, answer: parsed.data.answer, keywords, allProducts: scope?.allProducts })
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoRescueAnswers)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoRescueAnswers.id, id.data))
      .returning()
    if (!row) return null
    if (productIds !== undefined) {
      await tx.delete(demoRescueAnswerProducts).where(eq(demoRescueAnswerProducts.answerId, row.id))
      if (productIds.length > 0) await tx.insert(demoRescueAnswerProducts).values(productIds.map((productId) => ({ answerId: row.id, productId })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_rescue.update',
    targetType: 'demo_rescue_answer',
    targetId: updated.id,
    meta: { question: updated.question, fields: [...Object.keys(changes), ...(productIds === undefined ? [] : ['productIds'])] },
  })
  const [data] = await withProducts([updated])
  res.json({ data, error: null, meta: {} })
})

demoRescueRoutes.delete('/demo-rescue-answers/:id', ...gate, async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoRescueAnswers).where(eq(demoRescueAnswers.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_rescue.delete',
    targetType: 'demo_rescue_answer',
    targetId: deleted.id,
    meta: { question: deleted.question, keywords: deleted.keywords },
  })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})
