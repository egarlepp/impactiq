import { Router } from 'express'
import { z } from 'zod'
import { and, eq, isNotNull, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoPrepStepProducts, demoPrepSteps } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { prepStepOrder, prepStepShapes } from '../../services/playbooks/prepSteps.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import { PREP_STEP_LABEL_MAX, PREP_STEPS_MAX } from '../../../shared/demoPrepSteps.js'

// Playbooks → Before You Share (v1.638.0, src/shared/demoPrepSteps.ts): the Green room's
// checklist. Scoped like a pain, approved like a pain (approval kind `prep_steps`). A base step
// keeps its `key`; clearing its label (null) brings the locale text back.
export const demoPrepStepsRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const label = z.string().trim().min(1).max(PREP_STEP_LABEL_MAX)
const productIds = z.array(uuid).max(500)
const createSchema = z.object({ label, allProducts: z.boolean().default(true), productIds: productIds.default([]) })
const patchSchema = z.object({
  label: label.nullable(),
  scope: z.object({ allProducts: z.boolean(), productIds }),
}).partial()

const invalid = { data: null, error: 'errors.demos.prep_step_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.prep_step_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const productMissing = { data: null, error: 'errors.demos.product_not_found', meta: {} }

/** Whether another step already says this (case ignored). Base steps never reworded have no stored text. */
async function labelTaken(value: string, exceptId?: string): Promise<boolean> {
  const same = and(isNotNull(demoPrepSteps.label), sql`lower(${demoPrepSteps.label}) = ${value.toLowerCase()}`)
  const rows = await db.select({ id: demoPrepSteps.id }).from(demoPrepSteps)
    .where(exceptId ? and(same, ne(demoPrepSteps.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

demoPrepStepsRoutes.get('/demo-prep-steps', ...gate, async (req, res) => {
  const rows = await db.select().from(demoPrepSteps).orderBy(...prepStepOrder)
  res.json({ data: await stampShaped(req, rows, await prepStepShapes(rows)), error: null, meta: {} })
})

demoPrepStepsRoutes.post('/demo-prep-steps', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const d = parsed.data
  const linked = await scopeProductIds(d.allProducts, d.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (await labelTaken(d.label)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)`, last: sql<string | null>`max(${demoPrepSteps.position})` }).from(demoPrepSteps)
  if (Number(stats?.count ?? 0) >= PREP_STEPS_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const position = stats?.last === null || stats?.last === undefined ? 0 : Number(stats.last) + 1
  const approval = await newContentFor(req)
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoPrepSteps).values({ label: d.label, position, allProducts: d.allProducts, updatedBy: req.user!.id, ...approval }).returning()
    if (linked.length > 0) await tx.insert(demoPrepStepProducts).values(linked.map((productId) => ({ stepId: row!.id, productId })))
    return row!
  })
  await logAudit(req, {
    action: 'demo_prep_step.create',
    targetType: 'demo_prep_step',
    targetId: inserted.id,
    meta: { label: d.label, allProducts: d.allProducts, products: linked.length },
  })
  const [data] = await stampShaped(req, [inserted], await prepStepShapes([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

demoPrepStepsRoutes.patch('/demo-prep-steps/:id', ...gate, contentWriteGuard(demoPrepSteps, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const [current] = await db.select().from(demoPrepSteps).where(eq(demoPrepSteps.id, id.data)).limit(1)
  if (!current) { res.status(404).json(notFound); return }
  const { scope } = parsed.data
  // Only a base step may go back to its locale text; an added one always needs its own.
  if (parsed.data.label === null && current.key === null) { res.status(400).json(invalid); return }
  const linked = scope === undefined ? undefined : await scopeProductIds(scope.allProducts, scope.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (typeof parsed.data.label === 'string' && await labelTaken(parsed.data.label, id.data)) { res.status(409).json(duplicate); return }
  const changes = definedEntries({ label: parsed.data.label, allProducts: scope?.allProducts })
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoPrepSteps)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoPrepSteps.id, id.data))
      .returning()
    if (!row) return null
    if (linked !== undefined) {
      await tx.delete(demoPrepStepProducts).where(eq(demoPrepStepProducts.stepId, row.id))
      if (linked.length > 0) await tx.insert(demoPrepStepProducts).values(linked.map((productId) => ({ stepId: row.id, productId })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_prep_step.update',
    targetType: 'demo_prep_step',
    targetId: updated.id,
    meta: { label: updated.label ?? updated.key, fields: [...Object.keys(changes), ...(linked === undefined ? [] : ['productIds'])] },
  })
  const [data] = await stampShaped(req, [updated], await prepStepShapes([updated]))
  res.json({ data, error: null, meta: {} })
})

demoPrepStepsRoutes.delete('/demo-prep-steps/:id', ...gate, contentWriteGuard(demoPrepSteps, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoPrepSteps).where(eq(demoPrepSteps.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_prep_step.delete',
    targetType: 'demo_prep_step',
    targetId: deleted.id,
    meta: { label: deleted.label ?? deleted.key },
  })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})

// PUT /demo-prep-steps/order { ids }: the order the checklist is shown in. `ids` must be every step, each once.
const orderSchema = z.object({ ids: z.array(uuid).max(PREP_STEPS_MAX) })

demoPrepStepsRoutes.put('/demo-prep-steps/order', ...gate, async (req, res) => {
  const parsed = orderSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { ids } = parsed.data
  const known = new Set((await db.select({ id: demoPrepSteps.id }).from(demoPrepSteps)).map((r) => r.id))
  if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((x) => !known.has(x))) {
    res.status(400).json(invalid)
    return
  }
  await db.transaction(async (tx) => {
    for (const [position, stepId] of ids.entries()) await tx.update(demoPrepSteps).set({ position }).where(eq(demoPrepSteps.id, stepId))
  })
  await logAudit(req, { action: 'demo_prep_step.reorder', targetType: 'demo_prep_step', meta: { count: ids.length } })
  const all = await db.select().from(demoPrepSteps).orderBy(...prepStepOrder)
  res.json({ data: await stampShaped(req, all, await prepStepShapes(all)), error: null, meta: {} })
})
