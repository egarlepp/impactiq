import { Router, type Request } from 'express'
import { z } from 'zod'
import { asc, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoObjections, products } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stamped, stampedOne } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { applyOrder, closeGaps, countForProduct, countsByProduct, inScope, parseProductScope, type ProductScope } from '../../services/demos/ordered.js'
import { DEMO_CONTENT_PER_PRODUCT_MAX, DEMO_OBJECTION_ANSWER_MAX, DEMO_QUESTION_MAX } from '../../../shared/demoContent.js'

// Playbooks → Demo Content → Objections (docs/demos.md, phase 2). What a buyer
// pushes back with on one product, and the answer to give. Needs the Playbooks page key and is
// refused while Demos is off. Ordering rules are in services/demos/ordered.ts.
export const demoObjectionsRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const fields = {
  question: z.string().trim().min(1).max(DEMO_QUESTION_MAX),
  answer: z.string().trim().min(1).max(DEMO_OBJECTION_ANSWER_MAX),
}
const createSchema = z.object({ productId: z.string(), ...fields })
const patchSchema = z.object(fields).partial()

const invalid = { data: null, error: 'errors.demos.objection_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

demoObjectionsRoutes.get('/demo-objections/summary', ...gate, async (_req, res) => {
  res.json({ data: await countsByProduct(demoObjections), error: null, meta: {} })
})

demoObjectionsRoutes.get('/demo-objections', ...gate, async (req, res) => {
  const productId = parseProductScope(queryString(req, 'productId'))
  if (productId === undefined) { res.status(400).json(invalid); return }
  const rows = await db.select().from(demoObjections)
    .where(inScope(demoObjections, productId))
    .orderBy(asc(demoObjections.position), asc(demoObjections.createdAt))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})

demoObjectionsRoutes.post('/demo-objections', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { question, answer } = parsed.data
  const productId = parseProductScope(parsed.data.productId)
  if (productId === undefined) { res.status(400).json(invalid); return }
  // 'all' is content for every product (stored with no product).
  const [product] = productId === null ? [{ id: null, name: null }]
    : await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId)).limit(1)
  if (!product) { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  const count = await countForProduct(demoObjections, productId)
  if (count >= DEMO_CONTENT_PER_PRODUCT_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const [inserted] = await db.insert(demoObjections)
    .values({ productId, position: count, question, answer, updatedBy: req.user!.id, ...await newContentFor(req) })
    .returning()
  await logAudit(req, {
    action: 'demo_objection.create',
    targetType: 'demo_objection',
    targetId: inserted!.id,
    meta: { question: inserted!.question, productId, productName: product.name },
  })
  res.status(201).json({ data: await stampedOne(req, inserted!), error: null, meta: {} })
})

demoObjectionsRoutes.patch('/demo-objections/:id', ...gate, contentWriteGuard(demoObjections, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const changes = definedEntries({ question: parsed.data.question, answer: parsed.data.answer })
  const [updated] = await db.update(demoObjections)
    .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
    .where(eq(demoObjections.id, id.data))
    .returning()
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_objection.update',
    targetType: 'demo_objection',
    targetId: updated.id,
    meta: { question: updated.question, productId: updated.productId, fields: Object.keys(changes) },
  })
  res.json({ data: await stampedOne(req, updated), error: null, meta: {} })
})

demoObjectionsRoutes.delete('/demo-objections/:id', ...gate, contentWriteGuard(demoObjections, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const deleted = await db.transaction(async (tx) => {
    const [row] = await tx.delete(demoObjections).where(eq(demoObjections.id, id.data)).returning()
    if (!row) return null
    await closeGaps(tx, demoObjections, row.productId)
    return row
  })
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_objection.delete',
    targetType: 'demo_objection',
    targetId: deleted.id,
    meta: { question: deleted.question, productId: deleted.productId },
  })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})

demoObjectionsRoutes.post('/demo-objections/reorder', ...gate, async (req, res) => {
  const parsed = z.object({ productId: z.string(), ids: z.array(uuid).min(1).max(DEMO_CONTENT_PER_PRODUCT_MAX) }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { ids } = parsed.data
  const productId = parseProductScope(parsed.data.productId)
  if (productId === undefined) { res.status(400).json(invalid); return }
  if (!await applyOrder(demoObjections, productId, ids)) {
    res.status(409).json({ data: null, error: 'errors.demos.reorder_mismatch', meta: {} }); return
  }
  await logAudit(req, { action: 'demo_objection.reorder', targetType: 'product', targetId: productId ?? 'all', meta: { count: ids.length } })
  const rows = await db.select().from(demoObjections).where(inScope(demoObjections, productId)).orderBy(asc(demoObjections.position))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})
