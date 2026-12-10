import { Router, type Request } from 'express'
import { z } from 'zod'
import { asc, eq, isNull } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoDiscoveryQuestions, products } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stamped } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { asksForDiscovery, checkedAsks, writeDiscoveryAsks } from '../../services/playbooks/questionLinks.js'
import { QUESTION_ASKS_MAX } from '../../../shared/demoQuestionLinks.js'
import { applyOrder, closeGaps, countForProduct, countsByProduct, inScope, parseProductScope } from '../../services/demos/ordered.js'
import {
  ALL_PRODUCTS_ID, DEMO_CONTENT_PER_PRODUCT_MAX, DEMO_HINT_MAX, DEMO_QUESTION_MAX, DISCOVERY_IMPACT_TYPES, DISCOVERY_OPTION_IMPACT_MAX,
  DISCOVERY_GROUP_LABEL_MAX, DISCOVERY_KINDS, DISCOVERY_OPTION_LABEL_MAX, DISCOVERY_STARTER_MAX, cleanDiscoveryOptions, discoveryOptionsProblem,
} from '../../../shared/demoContent.js'

// Playbooks → Demo Content → Discovery Questions (docs/demos.md, phase 2). The
// questions a presenter asks before one product's demo, each with the answers
// to pick from and what each answer means for the demo. Needs the Playbooks page key and is
// refused while Demos is off. Ordering rules are in services/demos/ordered.ts.
export const demoDiscoveryRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const fields = {
  question: z.string().trim().min(1).max(DEMO_QUESTION_MAX),
  hint: z.string().trim().max(DEMO_HINT_MAX),
  // Generous on count here: blank rows are dropped first, then the real
  // minimum and maximum are checked on what is left.
  options: z.array(z.object({
    label: z.string().max(DISCOVERY_OPTION_LABEL_MAX),
    impactType: z.enum(DISCOVERY_IMPACT_TYPES).default('info'),
    impactText: z.string().max(DISCOVERY_OPTION_IMPACT_MAX).default(''),
  })).max(50),
}
const groupLabel = z.string().trim().max(DISCOVERY_GROUP_LABEL_MAX)
// Ask During (src/shared/demoQuestionLinks.ts): the use cases and steps the question is tied to. Optional, and empty ties it to nothing.
const askDuring = z.array(z.object({ useCaseId: uuid, stepId: uuid.nullable() })).max(QUESTION_ASKS_MAX)
// productId is a product's id or 'all' (All products, stored as null): read with parseProductScope().
const createSchema = z.object({
  productId: z.string(), kind: z.enum(DISCOVERY_KINDS).default('choice'), groupLabel: groupLabel.default(''),
  question: fields.question, hint: fields.hint.default(''), options: fields.options.default([]), askDuring: askDuring.default([]),
})
// The kind is set when a question is added and never changes: Quick discovery answers are kept by question id.
const patchSchema = z.object({ ...fields, groupLabel, askDuring }).partial()
const starterSchema = z.object({
  items: z.array(z.object({ groupLabel: groupLabel.default(''), question: fields.question, hint: fields.hint.default('') })).min(1).max(DISCOVERY_STARTER_MAX),
})

const invalid = { data: null, error: 'errors.demos.discovery_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const badLinks = { data: null, error: 'errors.demos.question_links_invalid', meta: {} }

type QuestionRow = typeof demoDiscoveryQuestions.$inferSelect

/** The rows as the page reads them: stamped with their approval, each with where it is asked. */
async function shaped(req: Request, rows: readonly QuestionRow[]) {
  const [list, asks] = await Promise.all([stamped(req, rows), asksForDiscovery(rows.map((r) => r.id))])
  return list.map((r) => ({ ...r, askDuring: asks.get(r.id) ?? [] }))
}

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

demoDiscoveryRoutes.get('/demo-discovery-questions/summary', ...gate, async (_req, res) => {
  res.json({ data: await countsByProduct(demoDiscoveryQuestions), error: null, meta: {} })
})

demoDiscoveryRoutes.get('/demo-discovery-questions', ...gate, async (req, res) => {
  const productId = parseProductScope(queryString(req, 'productId'))
  if (productId === undefined) { res.status(400).json(invalid); return }
  const rows = await db.select().from(demoDiscoveryQuestions)
    .where(inScope(demoDiscoveryQuestions, productId))
    .orderBy(asc(demoDiscoveryQuestions.position), asc(demoDiscoveryQuestions.createdAt))
  res.json({ data: await shaped(req, rows), error: null, meta: {} })
})

demoDiscoveryRoutes.post('/demo-discovery-questions', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { kind, question, hint } = parsed.data
  const productId = parseProductScope(parsed.data.productId)
  if (productId === undefined) { res.status(400).json(invalid); return }
  // An open question is asked aloud and has no answers to pick from.
  const options = kind === 'open' ? [] : cleanDiscoveryOptions(parsed.data.options)
  if (kind === 'choice' && discoveryOptionsProblem(options)) { res.status(400).json(invalid); return }
  const [product] = productId === null ? [{ id: null, name: null }]
    : await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId)).limit(1)
  if (!product) { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  const count = await countForProduct(demoDiscoveryQuestions, productId)
  if (count >= DEMO_CONTENT_PER_PRODUCT_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  // A question for one product is tied only to that product's use cases; one for All products to any.
  const asks = await checkedAsks(parsed.data.askDuring, productId === null ? null : [productId])
  if (asks === null) { res.status(400).json(badLinks); return }
  const approval = await newContentFor(req)
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoDiscoveryQuestions)
      .values({ productId, position: count, kind, groupLabel: parsed.data.groupLabel, question, hint, options, updatedBy: req.user!.id, ...approval })
      .returning()
    await writeDiscoveryAsks(tx, row!.id, asks)
    return [row!]
  })
  await logAudit(req, {
    action: 'demo_discovery.create',
    targetType: 'demo_discovery_question',
    targetId: inserted[0]!.id,
    meta: { question: inserted[0]!.question, productId, productName: product.name, askDuring: asks.length },
  })
  res.status(201).json({ data: (await shaped(req, inserted))[0], error: null, meta: {} })
})

demoDiscoveryRoutes.patch('/demo-discovery-questions/:id', ...gate, contentWriteGuard(demoDiscoveryQuestions, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const [existing] = await db.select({ kind: demoDiscoveryQuestions.kind, productId: demoDiscoveryQuestions.productId }).from(demoDiscoveryQuestions).where(eq(demoDiscoveryQuestions.id, id.data)).limit(1)
  if (!existing) { res.status(404).json(notFound); return }
  // An open question never takes answers; a choice question keeps the usual minimum.
  const options = parsed.data.options === undefined || existing.kind === 'open' ? undefined : cleanDiscoveryOptions(parsed.data.options)
  if (options && discoveryOptionsProblem(options)) { res.status(400).json(invalid); return }
  const changes = definedEntries({ question: parsed.data.question, hint: parsed.data.hint, groupLabel: parsed.data.groupLabel, options })
  const asks = parsed.data.askDuring === undefined ? undefined : await checkedAsks(parsed.data.askDuring, existing.productId === null ? null : [existing.productId])
  if (asks === null) { res.status(400).json(badLinks); return }
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoDiscoveryQuestions)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoDiscoveryQuestions.id, id.data))
      .returning()
    if (row && asks !== undefined) await writeDiscoveryAsks(tx, row.id, asks)
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_discovery.update',
    targetType: 'demo_discovery_question',
    targetId: updated.id,
    meta: { question: updated.question, productId: updated.productId, fields: [...Object.keys(changes), ...(asks === undefined ? [] : ['askDuring'])] },
  })
  res.json({ data: (await shaped(req, [updated]))[0], error: null, meta: {} })
})

demoDiscoveryRoutes.delete('/demo-discovery-questions/:id', ...gate, contentWriteGuard(demoDiscoveryQuestions, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const deleted = await db.transaction(async (tx) => {
    const [row] = await tx.delete(demoDiscoveryQuestions).where(eq(demoDiscoveryQuestions.id, id.data)).returning()
    if (!row) return null
    await closeGaps(tx, demoDiscoveryQuestions, row.productId)
    return row
  })
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_discovery.delete',
    targetType: 'demo_discovery_question',
    targetId: deleted.id,
    meta: { question: deleted.question, productId: deleted.productId, options: deleted.options.length },
  })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})

demoDiscoveryRoutes.post('/demo-discovery-questions/reorder', ...gate, async (req, res) => {
  const parsed = z.object({ productId: z.string(), ids: z.array(uuid).min(1).max(DEMO_CONTENT_PER_PRODUCT_MAX) }).safeParse(req.body)
  const productId = parsed.success ? parseProductScope(parsed.data.productId) : undefined
  if (!parsed.success || productId === undefined) { res.status(400).json(invalid); return }
  const { ids } = parsed.data
  if (!await applyOrder(demoDiscoveryQuestions, productId, ids)) {
    res.status(409).json({ data: null, error: 'errors.demos.reorder_mismatch', meta: {} }); return
  }
  await logAudit(req, { action: 'demo_discovery.reorder', targetType: 'product', targetId: productId ?? ALL_PRODUCTS_ID, meta: { count: ids.length } })
  const rows = await db.select().from(demoDiscoveryQuestions)
    .where(inScope(demoDiscoveryQuestions, productId)).orderBy(asc(demoDiscoveryQuestions.position))
  res.json({ data: await shaped(req, rows), error: null, meta: {} })
})

// POST /demo-discovery-questions/starter — Add Starter Questions: a set of open
// questions for All products, sent by the page in the clicker's language. Only
// the ones not there yet (same text, any case) are added, after the existing
// ones, so a second click adds nothing. They follow the approval rule like any
// other new content and are ordinary rows afterwards: edit, reorder, delete.
demoDiscoveryRoutes.post('/demo-discovery-questions/starter', ...gate, async (req, res) => {
  const parsed = starterSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const approval = await newContentFor(req)
  const added = await db.transaction(async (tx) => {
    const have = await tx.select({ question: demoDiscoveryQuestions.question }).from(demoDiscoveryQuestions).where(isNull(demoDiscoveryQuestions.productId))
    const seen = new Set(have.map((r) => r.question.trim().toLowerCase()))
    const fresh = parsed.data.items.filter((item) => {
      const key = item.question.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }).slice(0, Math.max(0, DEMO_CONTENT_PER_PRODUCT_MAX - have.length))
    if (fresh.length === 0) return []
    return tx.insert(demoDiscoveryQuestions).values(fresh.map((item, i) => ({
      productId: null, position: have.length + i, kind: 'open' as const, groupLabel: item.groupLabel,
      question: item.question, hint: item.hint, options: [], updatedBy: req.user!.id, ...approval,
    }))).returning()
  })
  if (added.length > 0) {
    await logAudit(req, { action: 'demo_discovery.create', targetType: 'demo_discovery_question', targetId: added[0]!.id, meta: { starter: true, count: added.length } })
  }
  const rows = await db.select().from(demoDiscoveryQuestions)
    .where(isNull(demoDiscoveryQuestions.productId)).orderBy(asc(demoDiscoveryQuestions.position), asc(demoDiscoveryQuestions.createdAt))
  res.status(added.length > 0 ? 201 : 200).json({ data: await shaped(req, rows), error: null, meta: { added: added.length } })
})
