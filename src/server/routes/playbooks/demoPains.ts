import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoPainProducts, demoPains } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import { DEMO_LABEL_MAX, DEMO_PAINS_MAX, type DemoPain } from '../../../shared/demoContent.js'

// Playbooks → Demo Content → Pains (docs/demos.md, phase 2). The problem a demo is
// aimed at, picked when planning one (`painsForProducts()` in
// shared/demoContent.ts). A pain is for every product (`allProducts`) or for
// the products it names; a save needs one or the other, and deleting a product
// never widens a pain to every product. Needs the Playbooks page key, refused while Demos is off.
export const demoPainsRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const label = z.string().trim().min(1).max(DEMO_LABEL_MAX)
const productIds = z.array(uuid).max(500)
const createSchema = z.object({ label, allProducts: z.boolean().default(true), productIds: productIds.default([]) })
// Which products a pain is for changes as one thing: `scope` carries both parts.
const patchSchema = z.object({ label, scope: z.object({ allProducts: z.boolean(), productIds }) }).partial()

const invalid = { data: null, error: 'errors.demos.pain_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.pain_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const productMissing = { data: null, error: 'errors.demos.product_not_found', meta: {} }

type PainRow = typeof demoPains.$inferSelect

async function withProducts(rows: PainRow[]): Promise<DemoPain[]> {
  if (rows.length === 0) return []
  const links = await db.select().from(demoPainProducts).where(inArray(demoPainProducts.painId, rows.map((r) => r.id)))
  const byPain = new Map<string, string[]>()
  for (const link of links) byPain.set(link.painId, [...(byPain.get(link.painId) ?? []), link.productId])
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    allProducts: r.allProducts,
    productIds: r.allProducts ? [] : byPain.get(r.id) ?? [],
    updatedAt: r.updatedAt.toISOString(),
  }))
}

async function labelTaken(value: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${demoPains.label}) = ${value.toLowerCase()}`
  const rows = await db.select({ id: demoPains.id }).from(demoPains)
    .where(exceptId ? and(same, ne(demoPains.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

demoPainsRoutes.get('/demo-pains', ...gate, async (req, res) => {
  const rows = await db.select().from(demoPains).orderBy(asc(sql`lower(${demoPains.label})`))
  res.json({ data: await stampShaped(req, rows, await withProducts(rows)), error: null, meta: {} })
})

demoPainsRoutes.post('/demo-pains', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { allProducts } = parsed.data
  const linked = await scopeProductIds(allProducts, parsed.data.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (await labelTaken(parsed.data.label)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoPains)
  if (Number(stats?.count ?? 0) >= DEMO_PAINS_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const approval = await newContentFor(req)
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoPains).values({ label: parsed.data.label, allProducts, updatedBy: req.user!.id, ...approval }).returning()
    if (linked.length > 0) await tx.insert(demoPainProducts).values(linked.map((productId) => ({ painId: row!.id, productId })))
    return row!
  })
  await logAudit(req, { action: 'demo_pain.create', targetType: 'demo_pain', targetId: inserted.id, meta: { label: inserted.label, allProducts, products: linked.length } })
  const [data] = await stampShaped(req, [inserted], await withProducts([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

demoPainsRoutes.patch('/demo-pains/:id', ...gate, contentWriteGuard(demoPains, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { scope } = parsed.data
  const linked = scope === undefined ? undefined : await scopeProductIds(scope.allProducts, scope.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (parsed.data.label !== undefined && await labelTaken(parsed.data.label, id.data)) { res.status(409).json(duplicate); return }
  const changes = definedEntries({ label: parsed.data.label, allProducts: scope?.allProducts })
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoPains)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoPains.id, id.data))
      .returning()
    if (!row) return null
    if (linked !== undefined) {
      await tx.delete(demoPainProducts).where(eq(demoPainProducts.painId, row.id))
      if (linked.length > 0) await tx.insert(demoPainProducts).values(linked.map((productId) => ({ painId: row.id, productId })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_pain.update',
    targetType: 'demo_pain',
    targetId: updated.id,
    meta: { label: updated.label, fields: [...Object.keys(changes), ...(linked === undefined ? [] : ['productIds'])] },
  })
  const [data] = await stampShaped(req, [updated], await withProducts([updated]))
  res.json({ data, error: null, meta: {} })
})

demoPainsRoutes.delete('/demo-pains/:id', ...gate, contentWriteGuard(demoPains, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoPains).where(eq(demoPains.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_pain.delete', targetType: 'demo_pain', targetId: deleted.id, meta: { label: deleted.label } })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})
