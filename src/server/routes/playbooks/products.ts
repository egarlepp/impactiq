import { Router } from 'express'
import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../../db/index.js'
import { products, productTeams } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { validateProductIconDataUrl } from '../admin/themes.js'
import { definedEntries } from '../../lib/records.js'
import { logAudit } from '../../services/audit/log.js'
import {
  PRODUCT_CLOSING_QUESTION_MAX, PRODUCT_DEMO_STATUSES, PRODUCT_FAMILY_MAX, PRODUCT_RESONATED_ITEM_MAX,
  PRODUCT_RESONATED_MAX_ITEMS, PRODUCT_TAGLINE_MAX, cleanResonatedOptions,
} from '../../../shared/demos.js'

// Playbooks → Products (v1.562.0, moved out of Admin → Workplace): the product
// catalog, for anyone with the "playbooks" page key. Not behind the Demos
// switch: products are also what the Log Activity form offers, so the page
// stays reachable with Demos off (it then hides the demo fields).
export const productsRoutes = Router()

// GET /api/playbooks/products/catalog: every product with its teams, for the
// Products page. (GET /products is the short list the content pages pick from.)
productsRoutes.get('/products/catalog', requirePlaybooks, async (_req, res) => {
  const rows = await db.select().from(products).orderBy(asc(products.name))
  const teamLinks = await db.select().from(productTeams)
  const teamMap = new Map<string, string[]>()
  for (const l of teamLinks) {
    const list = teamMap.get(l.productId)
    if (list) list.push(l.teamId)
    else teamMap.set(l.productId, [l.teamId])
  }
  res.json({ data: rows.map((p) => ({ ...p, teamIds: teamMap.get(p.id) ?? [] })), error: null, meta: {} })
})

// v1.483.0: the demo fields (src/shared/demos.ts). Accepted whether or not
// Demos is switched on, so turning the switch off never loses what was typed;
// the Products page only shows them while it is on.
const demoText = (max: number) => z.string().trim().max(max)
const productDemoFields = {
  tagline: demoText(PRODUCT_TAGLINE_MAX).optional(),
  family: demoText(PRODUCT_FAMILY_MAX).nullable().optional(),
  moduleLabel: demoText(PRODUCT_FAMILY_MAX).nullable().optional(),
  closingQuestion: demoText(PRODUCT_CLOSING_QUESTION_MAX).optional(),
  resonatedOptions: z.array(z.string().max(PRODUCT_RESONATED_ITEM_MAX)).max(PRODUCT_RESONATED_MAX_ITEMS).optional(),
  // A lucide icon name as the shared icon picker saves it ("ShieldCheck").
  icon: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/).nullable().optional(),
  iconColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  demoStatus: z.enum(PRODUCT_DEMO_STATUSES).optional(),
}

type ProductDemoInput = z.infer<z.ZodObject<typeof productDemoFields>>

// The demo columns a request sets; a field the request left out is left alone.
function demoColumns(input: ProductDemoInput): Record<string, unknown> {
  const blankToNull = (v: string | null) => (v && v.trim() !== '' ? v : null)
  return definedEntries({
    tagline: input.tagline,
    family: input.family === undefined ? undefined : blankToNull(input.family),
    moduleLabel: input.moduleLabel === undefined ? undefined : blankToNull(input.moduleLabel),
    closingQuestion: input.closingQuestion,
    resonatedOptions: input.resonatedOptions === undefined ? undefined : cleanResonatedOptions(input.resonatedOptions),
    icon: input.icon,
    iconColor: input.iconColor === undefined || input.iconColor === null ? input.iconColor : input.iconColor.toLowerCase(),
    demoStatus: input.demoStatus,
  })
}

productsRoutes.post('/products', requirePlaybooks, async (req, res) => {
  const schema = z.object({
    name: z.string().min(1).max(200),
    space: z.string().max(100).optional(),
    abbreviation: z.string().max(20).optional(),
    isActive: z.boolean().optional(),
    teamIds: z.array(z.string().uuid()).default([]),
    iconDataUrl: z.string().optional().nullable(),
    ...productDemoFields,
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ data: null, error: parsed.error.message, meta: {} }); return }
  const iconDataUrl = validateProductIconDataUrl(parsed.data.iconDataUrl)
  const [inserted] = await db.insert(products).values({
    name: parsed.data.name,
    space: parsed.data.space ?? null,
    abbreviation: parsed.data.abbreviation ?? null,
    isActive: parsed.data.isActive ?? true,
    iconDataUrl,
    ...demoColumns(parsed.data),
  }).returning()
  if (inserted && parsed.data.teamIds.length > 0) {
    await db.insert(productTeams).values(parsed.data.teamIds.map((tid) => ({ productId: inserted.id, teamId: tid })))
  }
  if (inserted && inserted.demoStatus !== 'draft') {
    await logAudit(req, {
      action: 'product.demo_status.update',
      targetType: 'product',
      targetId: inserted.id,
      meta: { name: inserted.name, from: null, to: inserted.demoStatus },
    })
  }
  res.status(201).json({ data: { ...inserted, teamIds: parsed.data.teamIds }, error: null, meta: {} })
})

productsRoutes.patch('/products/:id', requirePlaybooks, async (req, res) => {
  const { id } = req.params as { id: string }
  if (!z.string().uuid().safeParse(id).success) { res.status(404).json({ data: null, error: 'errors.not_found', meta: {} }); return }
  const schema = z.object({
    name: z.string().min(1).max(200).optional(),
    space: z.string().max(100).nullable().optional(),
    abbreviation: z.string().max(20).nullable().optional(),
    isActive: z.boolean().optional(),
    teamIds: z.array(z.string().uuid()).optional(),
    iconDataUrl: z.string().nullable().optional(),
    ...productDemoFields,
    // Stamps "demo content reviewed" with now and the caller.
    markDemoReviewed: z.literal(true).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ data: null, error: parsed.error.message, meta: {} }); return }
  const [before] = await db.select({ name: products.name, demoStatus: products.demoStatus })
    .from(products).where(eq(products.id, id)).limit(1)
  if (!before) { res.status(404).json({ data: null, error: 'errors.not_found', meta: {} }); return }
  const { teamIds, iconDataUrl: rawIcon, markDemoReviewed, name, space, abbreviation, isActive } = parsed.data
  const patch: Record<string, unknown> = {
    ...definedEntries({ name, space, abbreviation, isActive }),
    ...demoColumns(parsed.data),
    updatedAt: new Date(),
  }
  if (rawIcon !== undefined) patch['iconDataUrl'] = validateProductIconDataUrl(rawIcon)
  if (markDemoReviewed) {
    patch['demoReviewedAt'] = new Date()
    patch['demoReviewedBy'] = req.user!.id
  }
  const [updated] = await db.update(products).set(patch).where(eq(products.id, id)).returning()
  if (teamIds !== undefined) {
    await db.delete(productTeams).where(eq(productTeams.productId, id))
    if (teamIds.length > 0) {
      await db.insert(productTeams).values(teamIds.map((tid) => ({ productId: id, teamId: tid })))
    }
  }
  if (updated && updated.demoStatus !== before.demoStatus) {
    await logAudit(req, {
      action: 'product.demo_status.update',
      targetType: 'product',
      targetId: id,
      meta: { name: updated.name, from: before.demoStatus, to: updated.demoStatus },
    })
  }
  if (updated && markDemoReviewed) {
    await logAudit(req, { action: 'product.demo_reviewed', targetType: 'product', targetId: id, meta: { name: updated.name } })
  }
  res.json({ data: updated, error: null, meta: {} })
})

productsRoutes.delete('/products/:id', requirePlaybooks, async (req, res) => {
  const { id } = req.params as { id: string }
  if (!z.string().uuid().safeParse(id).success) { res.status(404).json({ data: null, error: 'errors.not_found', meta: {} }); return }
  await db.delete(products).where(eq(products.id, id))
  res.json({ data: { id }, error: null, meta: {} })
})
