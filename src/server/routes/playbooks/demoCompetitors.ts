import { Router, type Request } from 'express'
import { z } from 'zod'
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoCompetitorCards, products } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stamped, stampedOne } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { applyOrder, closeGaps, countForProduct, countsByProduct, inScope, parseProductScope, type ProductScope } from '../../services/demos/ordered.js'
import {
  COMPETITOR_NAME_MAX, COMPETITOR_POINTS_MAX, COMPETITOR_POINT_DETAIL_MAX, COMPETITOR_POINT_HEADLINE_MAX,
  DEMO_CONTENT_PER_PRODUCT_MAX, cleanCompetitorPoints,
} from '../../../shared/demoContent.js'

// Playbooks → Demo Content → Competitor Cards (docs/demos.md, phase 2). One card
// per competitor of a product, with the points to make against it. Needs the Playbooks page key
// and is refused while Demos is off. A product has one card per competitor
// name (case ignored). Ordering rules are in services/demos/ordered.ts.
export const demoCompetitorsRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const fields = {
  competitor: z.string().trim().min(1).max(COMPETITOR_NAME_MAX),
  // Blank rows are dropped first, then the real maximum is checked.
  points: z.array(z.object({
    headline: z.string().max(COMPETITOR_POINT_HEADLINE_MAX),
    detail: z.string().max(COMPETITOR_POINT_DETAIL_MAX).default(''),
  })).max(100),
}
const createSchema = z.object({ productId: z.string(), competitor: fields.competitor, points: fields.points.default([]) })
const patchSchema = z.object(fields).partial()

const invalid = { data: null, error: 'errors.demos.competitor_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.competitor_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

/** Whether the product already has a card for this competitor (other than `exceptId`). */
async function nameTaken(productId: ProductScope, competitor: string, exceptId?: string): Promise<boolean> {
  const sameName = and(inScope(demoCompetitorCards, productId), sql`lower(${demoCompetitorCards.competitor}) = ${competitor.toLowerCase()}`)
  const rows = await db.select({ id: demoCompetitorCards.id }).from(demoCompetitorCards)
    .where(exceptId ? and(sameName, ne(demoCompetitorCards.id, exceptId)) : sameName).limit(1)
  return rows.length > 0
}

demoCompetitorsRoutes.get('/demo-competitor-cards/summary', ...gate, async (_req, res) => {
  res.json({ data: await countsByProduct(demoCompetitorCards), error: null, meta: {} })
})

demoCompetitorsRoutes.get('/demo-competitor-cards', ...gate, async (req, res) => {
  const productId = parseProductScope(queryString(req, 'productId'))
  if (productId === undefined) { res.status(400).json(invalid); return }
  const rows = await db.select().from(demoCompetitorCards)
    .where(inScope(demoCompetitorCards, productId))
    .orderBy(asc(demoCompetitorCards.position), asc(demoCompetitorCards.createdAt))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})

demoCompetitorsRoutes.post('/demo-competitor-cards', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { competitor } = parsed.data
  const points = cleanCompetitorPoints(parsed.data.points)
  if (points.length > COMPETITOR_POINTS_MAX) { res.status(400).json(invalid); return }
  const productId = parseProductScope(parsed.data.productId)
  if (productId === undefined) { res.status(400).json(invalid); return }
  // 'all' is content for every product (stored with no product).
  const [product] = productId === null ? [{ id: null, name: null }]
    : await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId)).limit(1)
  if (!product) { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  if (await nameTaken(productId, competitor)) { res.status(409).json(duplicate); return }
  const count = await countForProduct(demoCompetitorCards, productId)
  if (count >= DEMO_CONTENT_PER_PRODUCT_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const [inserted] = await db.insert(demoCompetitorCards)
    .values({ productId, position: count, competitor, points, updatedBy: req.user!.id, ...await newContentFor(req) })
    .returning()
  await logAudit(req, {
    action: 'demo_competitor.create',
    targetType: 'demo_competitor_card',
    targetId: inserted!.id,
    meta: { competitor: inserted!.competitor, productId, productName: product.name },
  })
  res.status(201).json({ data: await stampedOne(req, inserted!), error: null, meta: {} })
})

demoCompetitorsRoutes.patch('/demo-competitor-cards/:id', ...gate, contentWriteGuard(demoCompetitorCards, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const points = parsed.data.points === undefined ? undefined : cleanCompetitorPoints(parsed.data.points)
  if (points && points.length > COMPETITOR_POINTS_MAX) { res.status(400).json(invalid); return }
  const [existing] = await db.select({ productId: demoCompetitorCards.productId }).from(demoCompetitorCards).where(eq(demoCompetitorCards.id, id.data)).limit(1)
  if (!existing) { res.status(404).json(notFound); return }
  if (parsed.data.competitor !== undefined && await nameTaken(existing.productId, parsed.data.competitor, id.data)) {
    res.status(409).json(duplicate); return
  }
  const changes = definedEntries({ competitor: parsed.data.competitor, points })
  const [updated] = await db.update(demoCompetitorCards)
    .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
    .where(eq(demoCompetitorCards.id, id.data))
    .returning()
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_competitor.update',
    targetType: 'demo_competitor_card',
    targetId: updated.id,
    meta: { competitor: updated.competitor, productId: updated.productId, fields: Object.keys(changes) },
  })
  res.json({ data: await stampedOne(req, updated), error: null, meta: {} })
})

demoCompetitorsRoutes.delete('/demo-competitor-cards/:id', ...gate, contentWriteGuard(demoCompetitorCards, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const deleted = await db.transaction(async (tx) => {
    const [row] = await tx.delete(demoCompetitorCards).where(eq(demoCompetitorCards.id, id.data)).returning()
    if (!row) return null
    await closeGaps(tx, demoCompetitorCards, row.productId)
    return row
  })
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_competitor.delete',
    targetType: 'demo_competitor_card',
    targetId: deleted.id,
    meta: { competitor: deleted.competitor, productId: deleted.productId, points: deleted.points.length },
  })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})

demoCompetitorsRoutes.post('/demo-competitor-cards/reorder', ...gate, async (req, res) => {
  const parsed = z.object({ productId: z.string(), ids: z.array(uuid).min(1).max(DEMO_CONTENT_PER_PRODUCT_MAX) }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { ids } = parsed.data
  const productId = parseProductScope(parsed.data.productId)
  if (productId === undefined) { res.status(400).json(invalid); return }
  if (!await applyOrder(demoCompetitorCards, productId, ids)) {
    res.status(409).json({ data: null, error: 'errors.demos.reorder_mismatch', meta: {} }); return
  }
  await logAudit(req, { action: 'demo_competitor.reorder', targetType: 'product', targetId: productId ?? 'all', meta: { count: ids.length } })
  const rows = await db.select().from(demoCompetitorCards)
    .where(inScope(demoCompetitorCards, productId)).orderBy(asc(demoCompetitorCards.position))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})
