import { inArray } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import { db } from '../../db/index.js'

// Scoped Playbooks content (every product, or the products an item names)
// keeps its products in a link table. This reads them for a list of items.

/** A `<item>_products` table: the item's id column is passed beside it. */
export type ProductLinkTable = PgTable & { productId: AnyPgColumn }

/** Product ids by item id, for the given items. */
export async function productIdsByItem(table: ProductLinkTable, itemColumn: AnyPgColumn, itemIds: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (itemIds.length === 0) return out
  const links = await db.select({ itemId: itemColumn, productId: table.productId }).from(table).where(inArray(itemColumn, [...itemIds]))
  for (const link of links) {
    if (typeof link.itemId !== 'string' || typeof link.productId !== 'string') continue
    out.set(link.itemId, [...(out.get(link.itemId) ?? []), link.productId])
  }
  return out
}
