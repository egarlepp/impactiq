import { Router, type Request } from 'express'
import { z } from 'zod'
import { and, asc, eq, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoSteps, products } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stamped, stampedOne } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { STEP_ROLES } from '../../../shared/demoPlan.js'
import {
  DEMO_STEPS_PER_PRODUCT_MAX, DEMO_STEP_CHECK_IN_MAX, DEMO_STEP_DO_ACTION_MAX, DEMO_STEP_DO_DETAIL_MAX,
  DEMO_STEP_KEY_POINT_MAX, DEMO_STEP_LIST_MAX, DEMO_STEP_MAX_MINUTES, DEMO_STEP_TALK_MAX, DEMO_STEP_TITLE_MAX,
  DEMO_STEP_WHY_MAX, cleanDoSteps, cleanLines,
} from '../../../shared/demoSteps.js'

// Playbooks → Demo Content → Demo Steps (docs/demos.md, phase 2). The steps of one
// product's demo, in order. Needs the Playbooks page key (services/playbooks/access.ts) and is refused while
// Demos is off. Positions are 0..n-1 per product and are rewritten on every
// add, delete and reorder, so they never have gaps.
export const demoStepsRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const stepFields = {
  title: z.string().trim().min(1).max(DEMO_STEP_TITLE_MAX),
  durationMinutes: z.number().int().min(0).max(DEMO_STEP_MAX_MINUTES),
  optional: z.boolean(),
  role: z.enum(STEP_ROLES),
  talkTrack: z.array(z.string().max(DEMO_STEP_TALK_MAX)).max(DEMO_STEP_LIST_MAX),
  doSteps: z.array(z.object({
    action: z.string().max(DEMO_STEP_DO_ACTION_MAX),
    nav: z.string().max(DEMO_STEP_DO_DETAIL_MAX).default(''),
    tip: z.string().max(DEMO_STEP_DO_DETAIL_MAX).default(''),
  })).max(DEMO_STEP_LIST_MAX),
  keyPoints: z.array(z.string().max(DEMO_STEP_KEY_POINT_MAX)).max(DEMO_STEP_LIST_MAX),
  why: z.string().trim().max(DEMO_STEP_WHY_MAX),
  checkIn: z.string().trim().max(DEMO_STEP_CHECK_IN_MAX),
  // A lucide icon name as the shared icon picker saves it ("ShieldCheck").
  icon: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/).nullable(),
  iconColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
}
const createSchema = z.object({
  productId: uuid,
  title: stepFields.title,
  durationMinutes: stepFields.durationMinutes,
  optional: stepFields.optional.default(false),
  role: stepFields.role.default('core'),
  talkTrack: stepFields.talkTrack.default([]),
  doSteps: stepFields.doSteps.default([]),
  keyPoints: stepFields.keyPoints.default([]),
  why: stepFields.why.default(''),
  checkIn: stepFields.checkIn.default(''),
  icon: stepFields.icon.default(null),
  iconColor: stepFields.iconColor.default(null),
})
const patchSchema = z.object(stepFields).partial()

type StepInput = z.infer<typeof patchSchema>

// The columns a request sets; a field the request left out is left alone.
function stepColumns(input: StepInput): Record<string, unknown> {
  return definedEntries({
    title: input.title,
    durationMinutes: input.durationMinutes,
    optional: input.optional,
    role: input.role,
    talkTrack: input.talkTrack === undefined ? undefined : cleanLines(input.talkTrack),
    doSteps: input.doSteps === undefined ? undefined : cleanDoSteps(input.doSteps),
    keyPoints: input.keyPoints === undefined ? undefined : cleanLines(input.keyPoints),
    why: input.why,
    checkIn: input.checkIn,
    icon: input.icon,
    iconColor: input.iconColor === undefined || input.iconColor === null ? input.iconColor : input.iconColor.toLowerCase(),
  })
}

const invalid = { data: null, error: 'errors.demos.step_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

// How many steps each product has and how long they run, for the product
// picker. Products with no steps are left out.
demoStepsRoutes.get('/demo-steps/summary', ...gate, async (_req, res) => {
  const rows = await db.select({
    productId: demoSteps.productId,
    count: sql<string>`count(*)`,
    totalMinutes: sql<string>`coalesce(sum(${demoSteps.durationMinutes}), 0)`,
  }).from(demoSteps).groupBy(demoSteps.productId)
  res.json({
    data: rows.map((r) => ({ productId: r.productId, count: Number(r.count), totalMinutes: Number(r.totalMinutes) })),
    error: null,
    meta: {},
  })
})

demoStepsRoutes.get('/demo-steps', ...gate, async (req, res) => {
  const productId = uuid.safeParse(queryString(req, 'productId'))
  if (!productId.success) { res.status(400).json(invalid); return }
  const rows = await db.select().from(demoSteps)
    .where(eq(demoSteps.productId, productId.data))
    .orderBy(asc(demoSteps.position), asc(demoSteps.createdAt))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})

demoStepsRoutes.post('/demo-steps', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { productId, ...fields } = parsed.data
  const [product] = await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId)).limit(1)
  if (!product) { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoSteps).where(eq(demoSteps.productId, productId))
  const count = Number(stats?.count ?? 0)
  if (count >= DEMO_STEPS_PER_PRODUCT_MAX) { res.status(400).json({ data: null, error: 'errors.demos.step_limit', meta: {} }); return }
  const [inserted] = await db.insert(demoSteps).values({
    productId,
    position: count,
    title: fields.title,
    durationMinutes: fields.durationMinutes,
    ...stepColumns(fields),
    updatedBy: req.user!.id,
    ...await newContentFor(req),
  }).returning()
  await logAudit(req, {
    action: 'demo_step.create',
    targetType: 'demo_step',
    targetId: inserted!.id,
    meta: { title: inserted!.title, productId, productName: product.name },
  })
  res.status(201).json({ data: await stampedOne(req, inserted!), error: null, meta: {} })
})

demoStepsRoutes.patch('/demo-steps/:id', ...gate, contentWriteGuard(demoSteps, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const [updated] = await db.update(demoSteps)
    .set({ ...stepColumns(parsed.data), updatedBy: req.user!.id, updatedAt: new Date() })
    .where(eq(demoSteps.id, id.data))
    .returning()
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_step.update',
    targetType: 'demo_step',
    targetId: updated.id,
    meta: { title: updated.title, productId: updated.productId, fields: Object.keys(stepColumns(parsed.data)) },
  })
  res.json({ data: await stampedOne(req, updated), error: null, meta: {} })
})

demoStepsRoutes.delete('/demo-steps/:id', ...gate, contentWriteGuard(demoSteps, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const deleted = await db.transaction(async (tx) => {
    const [row] = await tx.delete(demoSteps).where(eq(demoSteps.id, id.data)).returning()
    if (!row) return null
    // Close the gap the deleted step left.
    const rest = await tx.select({ id: demoSteps.id }).from(demoSteps)
      .where(eq(demoSteps.productId, row.productId))
      .orderBy(asc(demoSteps.position), asc(demoSteps.createdAt))
    for (const [index, step] of rest.entries()) {
      await tx.update(demoSteps).set({ position: index }).where(eq(demoSteps.id, step.id))
    }
    return row
  })
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_step.delete',
    targetType: 'demo_step',
    targetId: deleted.id,
    meta: { title: deleted.title, productId: deleted.productId, durationMinutes: deleted.durationMinutes, role: deleted.role },
  })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})

// Saves a new order for one product's steps. `ids` must be exactly that
// product's steps, so an order built from a stale list is refused, not
// half-applied.
demoStepsRoutes.post('/demo-steps/reorder', ...gate, async (req, res) => {
  const parsed = z.object({ productId: uuid, ids: z.array(uuid).min(1).max(DEMO_STEPS_PER_PRODUCT_MAX) }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { productId, ids } = parsed.data
  const ok = await db.transaction(async (tx) => {
    const current = await tx.select({ id: demoSteps.id }).from(demoSteps).where(eq(demoSteps.productId, productId))
    const have = new Set(current.map((r) => r.id))
    if (new Set(ids).size !== ids.length || ids.length !== have.size || ids.some((x) => !have.has(x))) return false
    for (const [index, stepId] of ids.entries()) {
      await tx.update(demoSteps).set({ position: index })
        .where(and(eq(demoSteps.id, stepId), eq(demoSteps.productId, productId)))
    }
    return true
  })
  if (!ok) { res.status(409).json({ data: null, error: 'errors.demos.reorder_mismatch', meta: {} }); return }
  await logAudit(req, { action: 'demo_step.reorder', targetType: 'product', targetId: productId, meta: { count: ids.length } })
  const rows = await db.select().from(demoSteps).where(eq(demoSteps.productId, productId)).orderBy(asc(demoSteps.position))
  res.json({ data: await stamped(req, rows), error: null, meta: {} })
})
