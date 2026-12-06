import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoStories, demoStoryProducts } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { shapeStories } from '../../services/playbooks/scriptLibrary.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import { DEMO_LABEL_MAX } from '../../../shared/demoContent.js'
import { SCRIPT_LIBRARY_MAX, STORY_PROFILE_MAX, STORY_TEXT_MAX } from '../../../shared/demoScriptLibrary.js'

// Playbooks → Stories (v1.543.0, docs/demos.md): customer stories a presenter
// tells to prove a point: who the customer is (never by name), the situation,
// what they did and the result. For every product or the products a story
// names, like a pain. Needs the Playbooks page key, refused while Demos is off.
export const demoStoriesRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const title = z.string().trim().min(1).max(DEMO_LABEL_MAX)
const body = z.string().trim().max(STORY_TEXT_MAX)
const fields = { customerProfile: z.string().trim().max(STORY_PROFILE_MAX), situation: body, approach: body, result: body }
const productIds = z.array(uuid).max(500)
const createSchema = z.object({
  title,
  customerProfile: fields.customerProfile.default(''), situation: body.default(''), approach: body.default(''), result: body.default(''),
  allProducts: z.boolean().default(true), productIds: productIds.default([]),
})
const patchSchema = z.object({ title, ...fields, scope: z.object({ allProducts: z.boolean(), productIds }) }).partial()

const invalid = { data: null, error: 'errors.demos.story_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.story_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const productMissing = { data: null, error: 'errors.demos.product_not_found', meta: {} }

/** A story needs its title and at least the situation or the result: a title alone tells nothing. */
const hasBody = (s: { situation: string; result: string }) => s.situation !== '' || s.result !== ''

async function taken(value: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${demoStories.title}) = ${value.toLowerCase()}`
  const rows = await db.select({ id: demoStories.id }).from(demoStories)
    .where(exceptId ? and(same, ne(demoStories.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

demoStoriesRoutes.get('/demo-stories', ...gate, async (req, res) => {
  const rows = await db.select().from(demoStories).orderBy(asc(sql`lower(${demoStories.title})`))
  res.json({ data: await stampShaped(req, rows, await shapeStories(rows)), error: null, meta: {} })
})

demoStoriesRoutes.post('/demo-stories', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success || !hasBody(parsed.data)) { res.status(400).json(invalid); return }
  const { allProducts, productIds: wanted, ...text } = parsed.data
  const linked = await scopeProductIds(allProducts, wanted)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (await taken(text.title)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoStories)
  if (Number(stats?.count ?? 0) >= SCRIPT_LIBRARY_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const approval = await newContentFor(req)
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoStories).values({ ...text, allProducts, updatedBy: req.user!.id, ...approval }).returning()
    if (linked.length > 0) await tx.insert(demoStoryProducts).values(linked.map((productId) => ({ storyId: row!.id, productId })))
    return row!
  })
  await logAudit(req, { action: 'demo_story.create', targetType: 'demo_story', targetId: inserted.id, meta: { title: inserted.title, allProducts, products: linked.length } })
  const [data] = await stampShaped(req, [inserted], await shapeStories([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

demoStoriesRoutes.patch('/demo-stories/:id', ...gate, contentWriteGuard(demoStories, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { scope, ...text } = parsed.data
  const linked = scope === undefined ? undefined : await scopeProductIds(scope.allProducts, scope.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (text.title !== undefined && await taken(text.title, id.data)) { res.status(409).json(duplicate); return }
  const changes = definedEntries({ ...text, allProducts: scope?.allProducts })
  const outcome = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(demoStories).where(eq(demoStories.id, id.data)).limit(1)
    if (!current) return 'missing' as const
    if (!hasBody({ situation: text.situation ?? current.situation, result: text.result ?? current.result })) return 'invalid' as const
    const [row] = await tx.update(demoStories)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoStories.id, id.data)).returning()
    if (!row) return 'missing' as const
    if (linked !== undefined) {
      await tx.delete(demoStoryProducts).where(eq(demoStoryProducts.storyId, row.id))
      if (linked.length > 0) await tx.insert(demoStoryProducts).values(linked.map((productId) => ({ storyId: row.id, productId })))
    }
    return row
  })
  if (outcome === 'missing') { res.status(404).json(notFound); return }
  if (outcome === 'invalid') { res.status(400).json(invalid); return }
  await logAudit(req, {
    action: 'demo_story.update', targetType: 'demo_story', targetId: outcome.id,
    meta: { title: outcome.title, fields: [...Object.keys(changes), ...(linked === undefined ? [] : ['productIds'])] },
  })
  const [data] = await stampShaped(req, [outcome], await shapeStories([outcome]))
  res.json({ data, error: null, meta: {} })
})

demoStoriesRoutes.delete('/demo-stories/:id', ...gate, contentWriteGuard(demoStories, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoStories).where(eq(demoStories.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_story.delete', targetType: 'demo_story', targetId: deleted.id, meta: { title: deleted.title } })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})
