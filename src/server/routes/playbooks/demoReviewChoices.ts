import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoReviewChoiceProducts, demoReviewChoices } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import {
  REVIEW_CHOICE_KINDS, REVIEW_CHOICE_LABEL_MAX, REVIEW_CHOICES_MAX, categoryFits, isIconColor,
  type DemoReviewChoice, type ReviewChoiceCategory, type ReviewChoiceKind,
} from '../../../shared/demoReviewChoices.js'

// Playbooks → After The Demo (v1.580.0, src/shared/demoReviewChoices.ts): What Came of It
// (Technical Assessment, Technical Sentiment, Next Steps) and Follow-Ups. One route for the four
// lists, each item carrying its `kind`. Scoped like a pain, approved like a pain (approval kind
// `review_choices`). A base item keeps its `key`; giving it a label renames it, clearing the
// label (null) brings the locale text back. Needs the Playbooks page key, refused while Demos is off.
export const demoReviewChoicesRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const kind = z.enum(REVIEW_CHOICE_KINDS)
const label = z.string().trim().min(1).max(REVIEW_CHOICE_LABEL_MAX)
const icon = z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9]+$/).nullable()
const iconColor = z.string().nullable().refine((v) => v === null || isIconColor(v))
const category = z.string().max(40).nullable()
const productIds = z.array(uuid).max(500)
const createSchema = z.object({
  kind,
  label,
  icon: icon.default(null),
  iconColor: iconColor.default(null),
  category: category.default(null),
  allProducts: z.boolean().default(true),
  productIds: productIds.default([]),
})
const patchSchema = z.object({
  label: label.nullable(),
  icon,
  iconColor,
  category,
  scope: z.object({ allProducts: z.boolean(), productIds }),
}).partial()

const invalid = { data: null, error: 'errors.demos.review_choice_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.review_choice_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const productMissing = { data: null, error: 'errors.demos.product_not_found', meta: {} }

type ChoiceRow = typeof demoReviewChoices.$inferSelect

async function withProducts(rows: ChoiceRow[]): Promise<Omit<DemoReviewChoice, 'approval'>[]> {
  if (rows.length === 0) return []
  const links = await db.select().from(demoReviewChoiceProducts).where(inArray(demoReviewChoiceProducts.choiceId, rows.map((r) => r.id)))
  const byChoice = new Map<string, string[]>()
  for (const link of links) byChoice.set(link.choiceId, [...(byChoice.get(link.choiceId) ?? []), link.productId])
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as ReviewChoiceKind,
    key: r.key,
    label: r.label,
    icon: r.icon,
    iconColor: r.iconColor,
    category: r.category as ReviewChoiceCategory | null,
    allProducts: r.allProducts,
    productIds: r.allProducts ? [] : byChoice.get(r.id) ?? [],
    position: r.position,
    updatedAt: r.updatedAt.toISOString(),
  }))
}

/** Whether another item of this kind already has this label (case ignored). Base items never renamed have none. */
async function labelTaken(k: ReviewChoiceKind, value: string, exceptId?: string): Promise<boolean> {
  const same = and(eq(demoReviewChoices.kind, k), isNotNull(demoReviewChoices.label), sql`lower(${demoReviewChoices.label}) = ${value.toLowerCase()}`)
  const rows = await db.select({ id: demoReviewChoices.id }).from(demoReviewChoices)
    .where(exceptId ? and(same, ne(demoReviewChoices.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

const ordered = [asc(demoReviewChoices.position), asc(demoReviewChoices.createdAt)]

demoReviewChoicesRoutes.get('/demo-review-choices', ...gate, async (req, res) => {
  const rows = await db.select().from(demoReviewChoices).orderBy(asc(demoReviewChoices.kind), ...ordered)
  res.json({ data: await stampShaped(req, rows, await withProducts(rows)), error: null, meta: {} })
})

demoReviewChoicesRoutes.post('/demo-review-choices', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const d = parsed.data
  if (!categoryFits(d.kind, d.category)) { res.status(400).json(invalid); return }
  const linked = await scopeProductIds(d.allProducts, d.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (await labelTaken(d.kind, d.label)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)`, last: sql<string | null>`max(${demoReviewChoices.position})` })
    .from(demoReviewChoices).where(eq(demoReviewChoices.kind, d.kind))
  if (Number(stats?.count ?? 0) >= REVIEW_CHOICES_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const position = stats?.last === null || stats?.last === undefined ? 0 : Number(stats.last) + 1
  const approval = await newContentFor(req)
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoReviewChoices).values({
      kind: d.kind, label: d.label, icon: d.icon, iconColor: d.iconColor, category: d.category,
      position, allProducts: d.allProducts, updatedBy: req.user!.id, ...approval,
    }).returning()
    if (linked.length > 0) await tx.insert(demoReviewChoiceProducts).values(linked.map((productId) => ({ choiceId: row!.id, productId })))
    return row!
  })
  await logAudit(req, {
    action: 'demo_review_choice.create',
    targetType: 'demo_review_choice',
    targetId: inserted.id,
    meta: { kind: d.kind, label: d.label, allProducts: d.allProducts, products: linked.length },
  })
  const [data] = await stampShaped(req, [inserted], await withProducts([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

demoReviewChoicesRoutes.patch('/demo-review-choices/:id', ...gate, contentWriteGuard(demoReviewChoices, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const [current] = await db.select().from(demoReviewChoices).where(eq(demoReviewChoices.id, id.data)).limit(1)
  if (!current) { res.status(404).json(notFound); return }
  const k = current.kind as ReviewChoiceKind
  const { scope } = parsed.data
  // Only a base item may go back to its locale text; an added one always needs a label.
  if (parsed.data.label === null && current.key === null) { res.status(400).json(invalid); return }
  if (parsed.data.category !== undefined && !categoryFits(k, parsed.data.category)) { res.status(400).json(invalid); return }
  const linked = scope === undefined ? undefined : await scopeProductIds(scope.allProducts, scope.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (typeof parsed.data.label === 'string' && await labelTaken(k, parsed.data.label, id.data)) { res.status(409).json(duplicate); return }
  const changes = definedEntries({
    label: parsed.data.label,
    icon: parsed.data.icon,
    iconColor: parsed.data.iconColor,
    category: parsed.data.category,
    allProducts: scope?.allProducts,
  })
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoReviewChoices)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoReviewChoices.id, id.data))
      .returning()
    if (!row) return null
    if (linked !== undefined) {
      await tx.delete(demoReviewChoiceProducts).where(eq(demoReviewChoiceProducts.choiceId, row.id))
      if (linked.length > 0) await tx.insert(demoReviewChoiceProducts).values(linked.map((productId) => ({ choiceId: row.id, productId })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_review_choice.update',
    targetType: 'demo_review_choice',
    targetId: updated.id,
    meta: { kind: k, label: updated.label ?? updated.key, fields: [...Object.keys(changes), ...(linked === undefined ? [] : ['productIds'])] },
  })
  const [data] = await stampShaped(req, [updated], await withProducts([updated]))
  res.json({ data, error: null, meta: {} })
})

demoReviewChoicesRoutes.delete('/demo-review-choices/:id', ...gate, contentWriteGuard(demoReviewChoices, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoReviewChoices).where(eq(demoReviewChoices.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_review_choice.delete',
    targetType: 'demo_review_choice',
    targetId: deleted.id,
    meta: { kind: deleted.kind, label: deleted.label ?? deleted.key },
  })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})

// PUT /demo-review-choices/order { kind, ids }: the order a list is offered in on the Review
// tab (tiles and dropdowns follow it). `ids` must be every item of that kind, each once.
const orderSchema = z.object({ kind, ids: z.array(uuid).max(REVIEW_CHOICES_MAX) })

demoReviewChoicesRoutes.put('/demo-review-choices/order', ...gate, async (req, res) => {
  const parsed = orderSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { kind: k, ids } = parsed.data
  const rows = await db.select({ id: demoReviewChoices.id }).from(demoReviewChoices).where(eq(demoReviewChoices.kind, k))
  const known = new Set(rows.map((r) => r.id))
  if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((x) => !known.has(x))) {
    res.status(400).json(invalid)
    return
  }
  await db.transaction(async (tx) => {
    for (const [position, choiceId] of ids.entries()) {
      await tx.update(demoReviewChoices).set({ position }).where(eq(demoReviewChoices.id, choiceId))
    }
  })
  await logAudit(req, { action: 'demo_review_choice.reorder', targetType: 'demo_review_choice', targetId: k, meta: { kind: k, count: ids.length } })
  const all = await db.select().from(demoReviewChoices).where(eq(demoReviewChoices.kind, k)).orderBy(...ordered)
  res.json({ data: await stampShaped(req, all, await withProducts(all)), error: null, meta: {} })
})
