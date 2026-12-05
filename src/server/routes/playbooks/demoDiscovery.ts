import { Router, type Request } from 'express'
import { z } from 'zod'
import { asc, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoDiscoveryQuestions, products } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stamped, stampedOne } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { applyOrder, closeGaps, countForProduct, countsByProduct } from '../../services/demos/ordered.js'
import {
  DEMO_CONTENT_PER_PRODUCT_MAX, DEMO_HINT_MAX, DEMO_QUESTION_MAX, DISCOVERY_IMPACT_TYPES, DISCOVERY_OPTION_IMPACT_MAX,
  DISCOVERY_OPTION_LABEL_MAX, cleanDiscoveryOptions, discoveryOptionsProblem,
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
const createSchema = z.object({ productId: uuid, question: fields.question, hint: fields.hint.default(''), options: fields.options })
const patchSchema = z.object(fields).partial()

const invalid = { data: null, error: 'errors.demos.discovery_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

demoDiscoveryRoutes.get('/demo-discovery-questions/summary', ...gate, async (_req, res) => {
  res.json({ data: await countsByProduct(demoDiscoveryQuestions), error: null, meta: {} })
})

demoDiscoveryRoutes.get('/demo-discovery-questions', ...gate, async (req, res) => {
  const productId = uuid.safeParse(queryString(req, 'productId'))
  if (!productId.success) { res.status(400).json(invalid); return }
  const rows = await db.select().from(demoDiscoveryQuestions)
    .where(eq(demoDiscoveryQuestions.productId, productId.data))
    .orderBy(asc(demoDiscoveryQuestions.position), asc(demoDiscoveryQuestions.createdAt))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})

demoDiscoveryRoutes.post('/demo-discovery-questions', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { productId, question, hint } = parsed.data
  const options = cleanDiscoveryOptions(parsed.data.options)
  if (discoveryOptionsProblem(options)) { res.status(400).json(invalid); return }
  const [product] = await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId)).limit(1)
  if (!product) { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  const count = await countForProduct(demoDiscoveryQuestions, productId)
  if (count >= DEMO_CONTENT_PER_PRODUCT_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const [inserted] = await db.insert(demoDiscoveryQuestions)
    .values({ productId, position: count, question, hint, options, updatedBy: req.user!.id, ...await newContentFor(req) })
    .returning()
  await logAudit(req, {
    action: 'demo_discovery.create',
    targetType: 'demo_discovery_question',
    targetId: inserted!.id,
    meta: { question: inserted!.question, productId, productName: product.name },
  })
  res.status(201).json({ data: await stampedOne(req, inserted!), error: null, meta: {} })
})

demoDiscoveryRoutes.patch('/demo-discovery-questions/:id', ...gate, contentWriteGuard(demoDiscoveryQuestions, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const options = parsed.data.options === undefined ? undefined : cleanDiscoveryOptions(parsed.data.options)
  if (options && discoveryOptionsProblem(options)) { res.status(400).json(invalid); return }
  const changes = definedEntries({ question: parsed.data.question, hint: parsed.data.hint, options })
  const [updated] = await db.update(demoDiscoveryQuestions)
    .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
    .where(eq(demoDiscoveryQuestions.id, id.data))
    .returning()
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_discovery.update',
    targetType: 'demo_discovery_question',
    targetId: updated.id,
    meta: { question: updated.question, productId: updated.productId, fields: Object.keys(changes) },
  })
  res.json({ data: await stampedOne(req, updated), error: null, meta: {} })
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
  const parsed = z.object({ productId: uuid, ids: z.array(uuid).min(1).max(DEMO_CONTENT_PER_PRODUCT_MAX) }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { productId, ids } = parsed.data
  if (!await applyOrder(demoDiscoveryQuestions, productId, ids)) {
    res.status(409).json({ data: null, error: 'errors.demos.reorder_mismatch', meta: {} }); return
  }
  await logAudit(req, { action: 'demo_discovery.reorder', targetType: 'product', targetId: productId, meta: { count: ids.length } })
  const rows = await db.select().from(demoDiscoveryQuestions)
    .where(eq(demoDiscoveryQuestions.productId, productId)).orderBy(asc(demoDiscoveryQuestions.position))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})
