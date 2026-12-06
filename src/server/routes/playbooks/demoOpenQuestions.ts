import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoOpenQuestionProducts, demoOpenQuestions } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { shapeOpenQuestions } from '../../services/playbooks/scriptLibrary.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import {
  OPEN_QUESTION_GROUP_MAX, OPEN_QUESTION_MAX, OPEN_QUESTION_STARTER_MAX, SCRIPT_LIBRARY_MAX,
} from '../../../shared/demoScriptLibrary.js'

// Playbooks → Open-Ended Questions (v1.543.0, docs/demos.md): questions asked
// aloud while showing something, under optional headings. For every product or
// the products a question names, like a pain. Needs the Playbooks page key,
// refused while Demos is off.
export const demoOpenQuestionsRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const question = z.string().trim().min(1).max(OPEN_QUESTION_MAX)
const groupLabel = z.string().trim().max(OPEN_QUESTION_GROUP_MAX)
const productIds = z.array(uuid).max(500)
const createSchema = z.object({ question, groupLabel: groupLabel.default(''), allProducts: z.boolean().default(true), productIds: productIds.default([]) })
const patchSchema = z.object({ question, groupLabel, scope: z.object({ allProducts: z.boolean(), productIds }) }).partial()
const starterSchema = z.object({ items: z.array(z.object({ question, groupLabel: groupLabel.default('') })).min(1).max(OPEN_QUESTION_STARTER_MAX) })

const invalid = { data: null, error: 'errors.demos.open_question_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.open_question_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const productMissing = { data: null, error: 'errors.demos.product_not_found', meta: {} }
const full = { data: null, error: 'errors.demos.content_limit', meta: {} }

const listOrder = [asc(sql`lower(${demoOpenQuestions.groupLabel})`), asc(demoOpenQuestions.createdAt), asc(demoOpenQuestions.id)]

async function taken(value: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${demoOpenQuestions.question}) = ${value.toLowerCase()}`
  const rows = await db.select({ id: demoOpenQuestions.id }).from(demoOpenQuestions)
    .where(exceptId ? and(same, ne(demoOpenQuestions.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

async function count(): Promise<number> {
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoOpenQuestions)
  return Number(stats?.count ?? 0)
}

demoOpenQuestionsRoutes.get('/demo-open-questions', ...gate, async (req, res) => {
  const rows = await db.select().from(demoOpenQuestions).orderBy(...listOrder)
  res.json({ data: await stampShaped(req, rows, await shapeOpenQuestions(rows)), error: null, meta: {} })
})

demoOpenQuestionsRoutes.post('/demo-open-questions', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { allProducts } = parsed.data
  const linked = await scopeProductIds(allProducts, parsed.data.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (await taken(parsed.data.question)) { res.status(409).json(duplicate); return }
  if (await count() >= SCRIPT_LIBRARY_MAX) { res.status(400).json(full); return }
  const approval = await newContentFor(req)
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoOpenQuestions)
      .values({ question: parsed.data.question, groupLabel: parsed.data.groupLabel, allProducts, updatedBy: req.user!.id, ...approval }).returning()
    if (linked.length > 0) await tx.insert(demoOpenQuestionProducts).values(linked.map((productId) => ({ questionId: row!.id, productId })))
    return row!
  })
  await logAudit(req, { action: 'demo_open_question.create', targetType: 'demo_open_question', targetId: inserted.id, meta: { allProducts, products: linked.length } })
  const [data] = await stampShaped(req, [inserted], await shapeOpenQuestions([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

// POST /demo-open-questions/starter — Add Starter Questions: a short set for
// every product, sent by the page in the clicker's language. Only the ones not
// there yet (same text, any case) are added, so a second click adds nothing.
// They follow the approval rule and are ordinary rows afterwards.
demoOpenQuestionsRoutes.post('/demo-open-questions/starter', ...gate, async (req, res) => {
  const parsed = starterSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const approval = await newContentFor(req)
  const added = await db.transaction(async (tx) => {
    const have = await tx.select({ question: demoOpenQuestions.question }).from(demoOpenQuestions)
    const seen = new Set(have.map((r) => r.question.trim().toLowerCase()))
    const fresh = parsed.data.items.filter((item) => {
      const key = item.question.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }).slice(0, Math.max(0, SCRIPT_LIBRARY_MAX - have.length))
    if (fresh.length === 0) return []
    // One timestamp apart each, so the set keeps its order inside a heading.
    const now = Date.now()
    return tx.insert(demoOpenQuestions).values(fresh.map((item, i) => ({
      question: item.question, groupLabel: item.groupLabel, allProducts: true, updatedBy: req.user!.id, createdAt: new Date(now + i), ...approval,
    }))).returning({ id: demoOpenQuestions.id })
  })
  if (added.length > 0) {
    await logAudit(req, { action: 'demo_open_question.create', targetType: 'demo_open_question', targetId: added[0]!.id, meta: { starter: true, count: added.length } })
  }
  const rows = await db.select().from(demoOpenQuestions).orderBy(...listOrder)
  res.status(added.length > 0 ? 201 : 200).json({ data: await stampShaped(req, rows, await shapeOpenQuestions(rows)), error: null, meta: { added: added.length } })
})

demoOpenQuestionsRoutes.patch('/demo-open-questions/:id', ...gate, contentWriteGuard(demoOpenQuestions, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { scope } = parsed.data
  const linked = scope === undefined ? undefined : await scopeProductIds(scope.allProducts, scope.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (parsed.data.question !== undefined && await taken(parsed.data.question, id.data)) { res.status(409).json(duplicate); return }
  const changes = definedEntries({ question: parsed.data.question, groupLabel: parsed.data.groupLabel, allProducts: scope?.allProducts })
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoOpenQuestions)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoOpenQuestions.id, id.data)).returning()
    if (!row) return null
    if (linked !== undefined) {
      await tx.delete(demoOpenQuestionProducts).where(eq(demoOpenQuestionProducts.questionId, row.id))
      if (linked.length > 0) await tx.insert(demoOpenQuestionProducts).values(linked.map((productId) => ({ questionId: row.id, productId })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_open_question.update', targetType: 'demo_open_question', targetId: updated.id,
    meta: { fields: [...Object.keys(changes), ...(linked === undefined ? [] : ['productIds'])] },
  })
  const [data] = await stampShaped(req, [updated], await shapeOpenQuestions([updated]))
  res.json({ data, error: null, meta: {} })
})

demoOpenQuestionsRoutes.delete('/demo-open-questions/:id', ...gate, contentWriteGuard(demoOpenQuestions, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoOpenQuestions).where(eq(demoOpenQuestions.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_open_question.delete', targetType: 'demo_open_question', targetId: deleted.id, meta: { question: deleted.question } })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})
