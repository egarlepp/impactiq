import { Router, type Request } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  demoOpenQuestions, demoOutcomes, demoSteps, demoStories, demoUseCaseLinks, demoUseCases, demoValueStatements, products,
} from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { closeUseCaseGaps, inUseCaseScope, regroupSteps, shapeUseCases, type UseCaseScope } from '../../services/playbooks/useCases.js'
import { parseProductScope } from '../../services/demos/ordered.js'
import { ALL_PRODUCTS_ID } from '../../../shared/demoContent.js'
import { askTargets } from '../../services/playbooks/questionLinks.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { EXPECTED_OUTCOME_KEYS, isExpectedOutcomeKey } from '../../../shared/demoRecord.js'
import {
  USE_CASES_PER_PRODUCT_MAX, USE_CASE_GOAL_MAX, USE_CASE_PICKS_MAX, USE_CASE_SIGNAL_MAX, USE_CASE_TITLE_MAX,
} from '../../../shared/demoUseCases.js'

// Playbooks → Build The Script → Use Cases (v1.547.0, docs/demos.md). A
// product's demo told goal first. A use case holds its goal and what it draws
// on (demo_use_case_links); its steps are demo steps that point at it
// (routes/playbooks/demoSteps.ts). Needs the Playbooks page key, refused while
// Demos is off. Positions are 0..n-1 per product, and every change that moves
// a use case regroups the product's steps (regroupSteps). The use cases kept for All products
// (v1.585.0) are a list of their own: the page sends productId 'all', stored as a null product.
export const demoUseCasesRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const picks = z.array(uuid).max(USE_CASE_PICKS_MAX)
const fields = {
  title: z.string().trim().min(1).max(USE_CASE_TITLE_MAX),
  goal: z.string().trim().max(USE_CASE_GOAL_MAX),
  successSignal: z.string().trim().max(USE_CASE_SIGNAL_MAX),
  links: z.object({
    outcomeKeys: z.array(z.enum(EXPECTED_OUTCOME_KEYS)).max(EXPECTED_OUTCOME_KEYS.length).default([]),
    outcomeIds: picks.default([]),
    valueIds: picks.default([]),
    storyIds: picks.default([]),
    questionIds: picks.default([]),
  }),
}
/** A product's id, or 'all' for the list kept for All products. */
const scope = z.union([uuid, z.literal(ALL_PRODUCTS_ID)]).transform((v): UseCaseScope => (v === ALL_PRODUCTS_ID ? null : v))
const createSchema = z.object({
  productId: scope,
  title: fields.title,
  goal: fields.goal.default(''),
  successSignal: fields.successSignal.default(''),
  links: fields.links.optional(),
})
const patchSchema = z.object(fields).partial()

const invalid = { data: null, error: 'errors.demos.use_case_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }

type Links = z.infer<typeof fields.links>
type Tie = Omit<typeof demoUseCaseLinks.$inferInsert, 'useCaseId' | 'id'>

async function existing(table: typeof demoOutcomes | typeof demoValueStatements | typeof demoStories | typeof demoOpenQuestions, wanted: readonly string[]): Promise<string[]> {
  const ids = [...new Set(wanted)]
  if (ids.length === 0) return []
  const rows = await db.select({ id: table.id }).from(table).where(inArray(table.id, ids))
  const have = new Set(rows.map((r) => r.id))
  // The order picked is the order kept.
  return ids.filter((id) => have.has(id))
}

/** What a use case draws on: only items that exist, each once, in the order picked. Read before the save's transaction opens. */
async function tiesFor(wanted: Links): Promise<Tie[]> {
  const [outcomeIds, valueIds, storyIds, questionIds] = await Promise.all([
    existing(demoOutcomes, wanted.outcomeIds),
    existing(demoValueStatements, wanted.valueIds),
    existing(demoStories, wanted.storyIds),
    existing(demoOpenQuestions, wanted.questionIds),
  ])
  const ties: Omit<Tie, 'position'>[] = [
    ...[...new Set(wanted.outcomeKeys)].filter(isExpectedOutcomeKey).map((outcomeKey) => ({ outcomeKey })),
    ...outcomeIds.map((outcomeId) => ({ outcomeId })),
    ...valueIds.map((valueId) => ({ valueId })),
    ...storyIds.map((storyId) => ({ storyId })),
    ...questionIds.map((questionId) => ({ questionId })),
  ]
  return ties.map((tie, position) => ({ ...tie, position }))
}

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

async function listFor(req: Request, productId: UseCaseScope) {
  const rows = await db.select().from(demoUseCases)
    .where(inUseCaseScope(demoUseCases.productId, productId))
    .orderBy(asc(demoUseCases.position), asc(demoUseCases.createdAt))
  return stampShaped(req, rows, await shapeUseCases(rows))
}

// How many use cases each product has, for the product picker. Products with none are left out.
demoUseCasesRoutes.get('/demo-use-cases/summary', ...gate, async (_req, res) => {
  const rows = await db.select({ productId: demoUseCases.productId, count: sql<string>`count(*)` }).from(demoUseCases).groupBy(demoUseCases.productId)
  res.json({ data: rows.map((r) => ({ productId: r.productId ?? ALL_PRODUCTS_ID, count: Number(r.count) })), error: null, meta: {} })
})

// Every product's use cases with their steps, for the Ask During picker on the question pages
// (src/shared/demoQuestionLinks.ts).
demoUseCasesRoutes.get('/demo-use-cases/ask-targets', ...gate, async (_req, res) => {
  res.json({ data: await askTargets(), error: null, meta: {} })
})

demoUseCasesRoutes.get('/demo-use-cases', ...gate, async (req, res) => {
  const productId = parseProductScope(queryString(req, 'productId'))
  if (productId === undefined) { res.status(400).json(invalid); return }
  res.json({ data: await listFor(req, productId), error: null, meta: {} })
})

demoUseCasesRoutes.post('/demo-use-cases', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { productId } = parsed.data
  const [product] = productId === null ? [] : await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId)).limit(1)
  if (productId !== null && !product) { res.status(404).json({ data: null, error: 'errors.demos.product_not_found', meta: {} }); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoUseCases).where(inUseCaseScope(demoUseCases.productId, productId))
  const count = Number(stats?.count ?? 0)
  if (count >= USE_CASES_PER_PRODUCT_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const approval = await newContentFor(req)
  const ties = parsed.data.links ? await tiesFor(parsed.data.links) : []
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoUseCases).values({
      productId, position: count, title: parsed.data.title, goal: parsed.data.goal, successSignal: parsed.data.successSignal,
      updatedBy: req.user!.id, ...approval,
    }).returning()
    if (ties.length > 0) await tx.insert(demoUseCaseLinks).values(ties.map((tie) => ({ ...tie, useCaseId: row!.id })))
    return row!
  })
  await logAudit(req, { action: 'demo_use_case.create', targetType: 'demo_use_case', targetId: inserted.id, meta: { title: inserted.title, productId, productName: product?.name ?? null } })
  const [data] = await stampShaped(req, [inserted], await shapeUseCases([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

demoUseCasesRoutes.patch('/demo-use-cases/:id', ...gate, contentWriteGuard(demoUseCases, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const changes = definedEntries({ title: parsed.data.title, goal: parsed.data.goal, successSignal: parsed.data.successSignal })
  const ties = parsed.data.links === undefined ? undefined : await tiesFor(parsed.data.links)
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoUseCases)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoUseCases.id, id.data)).returning()
    if (!row) return null
    if (ties !== undefined) {
      await tx.delete(demoUseCaseLinks).where(eq(demoUseCaseLinks.useCaseId, row.id))
      if (ties.length > 0) await tx.insert(demoUseCaseLinks).values(ties.map((tie) => ({ ...tie, useCaseId: row.id })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_use_case.update', targetType: 'demo_use_case', targetId: updated.id,
    meta: { title: updated.title, productId: updated.productId, fields: [...Object.keys(changes), ...(ties === undefined ? [] : ['links'])] },
  })
  const [data] = await stampShaped(req, [updated], await shapeUseCases([updated]))
  res.json({ data, error: null, meta: {} })
})

// A use case that still has steps is not deleted: its steps are part of the product's demo,
// so they are moved or deleted first, by hand.
demoUseCasesRoutes.delete('/demo-use-cases/:id', ...gate, contentWriteGuard(demoUseCases, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoSteps).where(eq(demoSteps.useCaseId, id.data))
  if (Number(stats?.count ?? 0) > 0) { res.status(409).json({ data: null, error: 'errors.demos.use_case_has_steps', meta: {} }); return }
  const deleted = await db.transaction(async (tx) => {
    const [row] = await tx.delete(demoUseCases).where(eq(demoUseCases.id, id.data)).returning()
    if (!row) return null
    await closeUseCaseGaps(tx, row.productId)
    await regroupSteps(tx, row.productId)
    return row
  })
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_use_case.delete', targetType: 'demo_use_case', targetId: deleted.id, meta: { title: deleted.title, productId: deleted.productId } })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})

// Saves a new order for one product's use cases, and puts its steps in that order too. `ids`
// must be exactly that product's use cases, so an order built from a stale list is refused.
demoUseCasesRoutes.post('/demo-use-cases/reorder', ...gate, async (req, res) => {
  const parsed = z.object({ productId: scope, ids: z.array(uuid).min(1).max(USE_CASES_PER_PRODUCT_MAX) }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { productId, ids } = parsed.data
  const ok = await db.transaction(async (tx) => {
    const current = await tx.select({ id: demoUseCases.id }).from(demoUseCases).where(inUseCaseScope(demoUseCases.productId, productId))
    const have = new Set(current.map((r) => r.id))
    if (new Set(ids).size !== ids.length || ids.length !== have.size || ids.some((x) => !have.has(x))) return false
    for (const [index, useCaseId] of ids.entries()) {
      await tx.update(demoUseCases).set({ position: index }).where(and(eq(demoUseCases.id, useCaseId), inUseCaseScope(demoUseCases.productId, productId)))
    }
    await regroupSteps(tx, productId)
    return true
  })
  if (!ok) { res.status(409).json({ data: null, error: 'errors.demos.reorder_mismatch', meta: {} }); return }
  await logAudit(req, { action: 'demo_use_case.reorder', targetType: 'product', targetId: productId ?? ALL_PRODUCTS_ID, meta: { count: ids.length } })
  res.json({ data: await listFor(req, productId), error: null, meta: {} })
})
