import { Router } from 'express'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../../db/index.js'
import { products } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { logAudit } from '../../services/audit/log.js'
import { CriteriaIqError, listCriteriaIqSolutions } from '../../services/criteriaiq/client.js'
import { isCriteriaIqConfigured } from '../../services/criteriaiq/config.js'
import { PRODUCT_FAMILY_MAX } from '../../../shared/demos.js'
import {
  CRITERIAIQ_IMPORT_MAX_ITEMS, criteriaIqImportItems, criteriaIqImportName, isCriteriaIqImportRef,
  matchCriteriaIqImportItem, type CriteriaIqImportExisting, type CriteriaIqImportItem,
} from '../../../shared/criteriaiqImport.js'

// Playbooks → Products → Import from CriteriaIQ (v1.484.0; moved out of Admin
// in v1.562.0). Anyone with the "playbooks" page key, like every other change
// to the product catalog. Read-only towards CriteriaIQ.
//
// What an import does to a product:
//   new     — adds it (active, demo status Draft, on no team yet).
//   match   — an existing product with the same name: links it, and sets its
//             family and component. Its name is left alone.
//   linked  — imported before: refreshes its family and component.
// A product's icon is only set when it has none. Nothing is ever deleted.
export const productsImportRoutes = Router()

const NAME_MAX = 200
const ICON_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/

function clip(v: string, max: number): string {
  return v.length > max ? v.slice(0, max).trimEnd() : v
}

// CriteriaIQ's names fitted to ImpactIQ's column limits.
function fitted(item: CriteriaIqImportItem): { name: string; family: string; moduleLabel: string | null; icon: string | null } {
  return {
    name: clip(criteriaIqImportName(item), NAME_MAX),
    family: clip(item.family, PRODUCT_FAMILY_MAX),
    moduleLabel: item.moduleLabel ? clip(item.moduleLabel, PRODUCT_FAMILY_MAX) : null,
    icon: item.iconName && ICON_NAME.test(item.iconName) ? item.iconName : null,
  }
}

async function existingProducts(): Promise<Array<CriteriaIqImportExisting & { icon: string | null }>> {
  return db.select({
    id: products.id, name: products.name, family: products.family, moduleLabel: products.moduleLabel,
    criteriaiqRef: products.criteriaiqRef, icon: products.icon,
  }).from(products)
}

function sendCriteriaIqError(res: import('express').Response, err: unknown): void {
  if (!(err instanceof CriteriaIqError)) throw err
  res.status(err.code === 'errors.criteriaiq.not_configured' ? 409 : 502).json({ data: null, error: err.code, meta: {} })
}

// Whether the Products page should offer the import at all.
productsImportRoutes.get('/products/criteriaiq-import/status', requirePlaybooks, async (_req, res) => {
  res.json({ data: { configured: await isCriteriaIqConfigured() }, error: null, meta: {} })
})

// What an import would do, item by item. Changes nothing.
productsImportRoutes.get('/products/criteriaiq-import', requirePlaybooks, async (_req, res) => {
  let items: CriteriaIqImportItem[]
  try {
    items = criteriaIqImportItems(await listCriteriaIqSolutions())
  } catch (err) { sendCriteriaIqError(res, err); return }
  const existing = await existingProducts()
  const byId = new Map(existing.map((p) => [p.id, p]))
  const data = items.map((item) => {
    const match = matchCriteriaIqImportItem(item, existing)
    const product = match.state === 'new' ? null : byId.get(match.productId) ?? null
    const fit = fitted(item)
    return {
      ref: item.ref,
      kind: item.kind,
      name: fit.name,
      family: fit.family,
      moduleLabel: fit.moduleLabel,
      description: item.description,
      state: match.state,
      productId: product?.id ?? null,
      productName: product?.name ?? null,
      // A linked product whose family and component already agree needs nothing.
      upToDate: match.state === 'linked' && !!product && product.family === fit.family && product.moduleLabel === fit.moduleLabel,
    }
  })
  res.json({ data: { items: data }, error: null, meta: {} })
})

const applySchema = z.object({
  refs: z.array(z.string().refine(isCriteriaIqImportRef)).min(1).max(CRITERIAIQ_IMPORT_MAX_ITEMS),
})

// Imports the chosen items. CriteriaIQ is read again here, so the result
// never depends on what the preview showed; a ref CriteriaIQ no longer lists
// is skipped and counted.
productsImportRoutes.post('/products/criteriaiq-import', requirePlaybooks, async (req, res) => {
  const parsed = applySchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ data: null, error: 'errors.products.import_invalid', meta: {} }); return }
  const wanted = new Set(parsed.data.refs)
  let items: CriteriaIqImportItem[]
  try {
    items = criteriaIqImportItems(await listCriteriaIqSolutions())
  } catch (err) { sendCriteriaIqError(res, err); return }
  const chosen = items.filter((i) => wanted.has(i.ref))

  const counts = { created: 0, linked: 0, updated: 0, unchanged: 0, missing: wanted.size - chosen.length }
  await db.transaction(async (tx) => {
    // Matched against a list kept current as rows are added and linked, so two
    // items in one request can never claim the same product.
    const existing = await tx.select({
      id: products.id, name: products.name, family: products.family, moduleLabel: products.moduleLabel,
      criteriaiqRef: products.criteriaiqRef, icon: products.icon,
    }).from(products)
    for (const item of chosen) {
      const fit = fitted(item)
      const match = matchCriteriaIqImportItem(item, existing)
      if (match.state === 'new') {
        const [row] = await tx.insert(products).values({
          name: fit.name, family: fit.family, moduleLabel: fit.moduleLabel, icon: fit.icon, criteriaiqRef: item.ref,
        }).returning({ id: products.id })
        existing.push({ id: row!.id, name: fit.name, family: fit.family, moduleLabel: fit.moduleLabel, criteriaiqRef: item.ref, icon: fit.icon })
        counts.created += 1
        continue
      }
      const product = existing.find((p) => p.id === match.productId)!
      const icon = product.icon ?? fit.icon
      const same = product.criteriaiqRef === item.ref && product.family === fit.family && product.moduleLabel === fit.moduleLabel && product.icon === icon
      if (same) { counts.unchanged += 1; continue }
      await tx.update(products)
        .set({ criteriaiqRef: item.ref, family: fit.family, moduleLabel: fit.moduleLabel, icon, updatedAt: new Date() })
        .where(eq(products.id, product.id))
      if (match.state === 'match') counts.linked += 1
      else counts.updated += 1
      Object.assign(product, { criteriaiqRef: item.ref, family: fit.family, moduleLabel: fit.moduleLabel, icon })
    }
  })

  await logAudit(req, { action: 'product.criteriaiq_import', targetType: 'product', targetId: 'criteriaiq', meta: counts })
  res.json({ data: counts, error: null, meta: {} })
})
