import type { Request } from 'express'
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoReviewChoiceProducts, demoReviewChoices } from '../../../../drizzle/schema.js'
import { newContentFor, stampShaped } from '../playbooks/approval.js'
import { logAudit } from '../audit/log.js'
import {
  REVIEW_CHOICES_MAX, type DemoReviewChoice, type ReviewChoiceCategory, type ReviewChoiceKind,
} from '../../../shared/demoReviewChoices.js'
import type { DemoReviewPick } from '../../../shared/demoReview.js'

// The After The Demo lists as a demo's Review tab reads them (v1.581.0). Playbooks keeps the
// lists (routes/playbooks/demoReviewChoices.ts); a review picks from the items that are
// approved, or the caller's own, and that are for every product or for one of the demo's.
// A pick is kept on the demo as a snapshot (DemoReviewPick). Something the owner writes in
// becomes a User Created item of that list, for every product, unless one with that name exists.

type ChoiceRow = typeof demoReviewChoices.$inferSelect

/** Rows as the routes send them, with their product ids (none for an item for every product). */
export async function reviewChoiceShapes(rows: readonly ChoiceRow[]): Promise<Omit<DemoReviewChoice, 'approval'>[]> {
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

const offered = (c: Pick<DemoReviewChoice, 'allProducts' | 'productIds'>, demoProducts: ReadonlySet<string>): boolean =>
  c.allProducts || c.productIds.some((p) => demoProducts.has(p))

const visibleTo = (r: Pick<ChoiceRow, 'approvedAt' | 'createdBy'>, callerId: string): boolean => r.approvedAt !== null || r.createdBy === callerId

/** Every item a review of a demo with these products can pick, in list order, with `approval`. */
export async function reviewChoicesForDemo(req: Request, productIds: readonly string[]): Promise<DemoReviewChoice[]> {
  const rows = (await db.select().from(demoReviewChoices).orderBy(asc(demoReviewChoices.kind), asc(demoReviewChoices.position), asc(demoReviewChoices.createdAt)))
    .filter((r) => visibleTo(r, req.user!.id))
  const shaped = await reviewChoiceShapes(rows)
  const products = new Set(productIds)
  const keep = shaped.map((s, i) => ({ s, row: rows[i]! })).filter(({ s }) => offered(s, products))
  return stampShaped(req, keep.map((k) => k.row), keep.map((k) => k.s))
}

export const toPick = (r: Pick<ChoiceRow, 'id' | 'key' | 'label' | 'icon' | 'iconColor' | 'category'>): DemoReviewPick => ({
  choiceId: r.id,
  key: r.label ? null : r.key,
  label: r.label,
  icon: r.icon,
  iconColor: r.iconColor,
  category: r.category as ReviewChoiceCategory | null,
})

export type PickInput = { choiceId: string } | { writeIn: string }

/**
 * The snapshot for a pick, or 'invalid' when the item is not of that kind or not one this demo
 * can pick. The demo's current pick of that kind stays valid as it is, even after its item
 * was unapproved or deleted, so saving a review never loses it.
 */
export async function resolveReviewPick(
  req: Request,
  kind: ReviewChoiceKind,
  input: PickInput,
  productIds: readonly string[],
  current: DemoReviewPick | null,
): Promise<DemoReviewPick | 'invalid'> {
  if ('choiceId' in input) {
    if (current && current.choiceId === input.choiceId) return current
    const [row] = await db.select().from(demoReviewChoices).where(and(eq(demoReviewChoices.id, input.choiceId), eq(demoReviewChoices.kind, kind))).limit(1)
    if (!row || !visibleTo(row, req.user!.id)) return 'invalid'
    const [shape] = await reviewChoiceShapes([row])
    if (!offered(shape!, new Set(productIds))) return 'invalid'
    return toPick(row)
  }
  const label = input.writeIn
  // Reuse an item of that kind with the same name (case ignored) the caller can pick.
  const same = await db.select().from(demoReviewChoices).where(and(
    eq(demoReviewChoices.kind, kind), isNotNull(demoReviewChoices.label), sql`lower(${demoReviewChoices.label}) = ${label.toLowerCase()}`,
  )).limit(1)
  if (same[0]) {
    if (!visibleTo(same[0], req.user!.id)) return 'invalid'
    return toPick(same[0])
  }
  const [stats] = await db.select({ count: sql<string>`count(*)`, last: sql<string | null>`max(${demoReviewChoices.position})` })
    .from(demoReviewChoices).where(eq(demoReviewChoices.kind, kind))
  if (Number(stats?.count ?? 0) >= REVIEW_CHOICES_MAX) return 'invalid'
  const position = stats?.last === null || stats?.last === undefined ? 0 : Number(stats.last) + 1
  const [row] = await db.insert(demoReviewChoices).values({
    kind, label, icon: null, iconColor: null, category: null, position, allProducts: true, updatedBy: req.user!.id, ...(await newContentFor(req)),
  }).returning()
  await logAudit(req, {
    action: 'demo_review_choice.create',
    targetType: 'demo_review_choice',
    targetId: row!.id,
    meta: { kind, label, allProducts: true, products: 0, source: 'demo_review' },
  })
  return toPick(row!)
}

/** Follow-Ups items by id that this caller may pick, for the icons on a demo's follow-ups. */
export async function followUpChoicesById(callerId: string, ids: readonly string[]): Promise<Map<string, ChoiceRow>> {
  if (ids.length === 0) return new Map()
  const rows = await db.select().from(demoReviewChoices).where(and(inArray(demoReviewChoices.id, [...new Set(ids)]), eq(demoReviewChoices.kind, 'follow_up')))
  return new Map(rows.filter((r) => visibleTo(r, callerId)).map((r) => [r.id, r]))
}
