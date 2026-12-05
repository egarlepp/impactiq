import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoOutcomeProducts, demoOutcomes } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import { DEMO_LABEL_MAX, DEMO_OUTCOMES_MAX, type DemoOutcome } from '../../../shared/demoContent.js'

// Playbooks → Outcomes (v1.537.0, docs/demos.md). What a demo is expected to
// lead to, beyond the built-in list every install has (EXPECTED_OUTCOME_KEYS).
// Scoped like a pain: every product (`allProducts`) or the products it names.
// Needs the Playbooks page key, refused while Demos is off.
export const demoOutcomesRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const label = z.string().trim().min(1).max(DEMO_LABEL_MAX)
const productIds = z.array(uuid).max(500)
const createSchema = z.object({ label, allProducts: z.boolean().default(true), productIds: productIds.default([]) })
// Which products a pain is for changes as one thing: `scope` carries both parts.
const patchSchema = z.object({ label, scope: z.object({ allProducts: z.boolean(), productIds }) }).partial()

const invalid = { data: null, error: 'errors.demos.outcome_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.outcome_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const productMissing = { data: null, error: 'errors.demos.product_not_found', meta: {} }

type OutcomeRow = typeof demoOutcomes.$inferSelect

async function withProducts(rows: OutcomeRow[]): Promise<DemoOutcome[]> {
  if (rows.length === 0) return []
  const links = await db.select().from(demoOutcomeProducts).where(inArray(demoOutcomeProducts.outcomeId, rows.map((r) => r.id)))
  const byOutcome = new Map<string, string[]>()
  for (const link of links) byOutcome.set(link.outcomeId, [...(byOutcome.get(link.outcomeId) ?? []), link.productId])
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    allProducts: r.allProducts,
    productIds: r.allProducts ? [] : byOutcome.get(r.id) ?? [],
    updatedAt: r.updatedAt.toISOString(),
  }))
}

async function labelTaken(value: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${demoOutcomes.label}) = ${value.toLowerCase()}`
  const rows = await db.select({ id: demoOutcomes.id }).from(demoOutcomes)
    .where(exceptId ? and(same, ne(demoOutcomes.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

demoOutcomesRoutes.get('/demo-outcomes', ...gate, async (req, res) => {
  const rows = await db.select().from(demoOutcomes).orderBy(asc(sql`lower(${demoOutcomes.label})`))
  res.json({ data: await stampShaped(req, rows, await withProducts(rows)), error: null, meta: {} })
})

demoOutcomesRoutes.post('/demo-outcomes', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { allProducts } = parsed.data
  const linked = await scopeProductIds(allProducts, parsed.data.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (await labelTaken(parsed.data.label)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoOutcomes)
  if (Number(stats?.count ?? 0) >= DEMO_OUTCOMES_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const approval = await newContentFor(req)
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoOutcomes).values({ label: parsed.data.label, allProducts, updatedBy: req.user!.id, ...approval }).returning()
    if (linked.length > 0) await tx.insert(demoOutcomeProducts).values(linked.map((productId) => ({ outcomeId: row!.id, productId })))
    return row!
  })
  await logAudit(req, { action: 'demo_outcome.create', targetType: 'demo_outcome', targetId: inserted.id, meta: { label: inserted.label, allProducts, products: linked.length } })
  const [data] = await stampShaped(req, [inserted], await withProducts([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

demoOutcomesRoutes.patch('/demo-outcomes/:id', ...gate, contentWriteGuard(demoOutcomes, 'edit'), async (req, res) => {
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
    const [row] = await tx.update(demoOutcomes)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoOutcomes.id, id.data))
      .returning()
    if (!row) return null
    if (linked !== undefined) {
      await tx.delete(demoOutcomeProducts).where(eq(demoOutcomeProducts.outcomeId, row.id))
      if (linked.length > 0) await tx.insert(demoOutcomeProducts).values(linked.map((productId) => ({ outcomeId: row.id, productId })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_outcome.update',
    targetType: 'demo_outcome',
    targetId: updated.id,
    meta: { label: updated.label, fields: [...Object.keys(changes), ...(linked === undefined ? [] : ['productIds'])] },
  })
  const [data] = await stampShaped(req, [updated], await withProducts([updated]))
  res.json({ data, error: null, meta: {} })
})

demoOutcomesRoutes.delete('/demo-outcomes/:id', ...gate, contentWriteGuard(demoOutcomes, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoOutcomes).where(eq(demoOutcomes.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_outcome.delete', targetType: 'demo_outcome', targetId: deleted.id, meta: { label: deleted.label } })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})
