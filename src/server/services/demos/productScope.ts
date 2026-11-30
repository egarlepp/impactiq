import { inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { products } from '../../../../drizzle/schema.js'

// Demo content that is not owned by one product (Rescue Me answers, pains) is
// for every product or for the products it names. This is the one check a save
// runs on that choice. Deleting a product never widens an item to every
// product: its links cascade away and the item is left with none, not offered.

/**
 * The product ids to link: none for an item for every product, else the named
 * ones without repeats. 'none' when it names no product, 'missing' when one of
 * them does not exist.
 */
export async function scopeProductIds(allProducts: boolean, ids: readonly string[]): Promise<string[] | 'none' | 'missing'> {
  if (allProducts) return []
  const unique = [...new Set(ids)]
  if (unique.length === 0) return 'none'
  const found = await db.select({ id: products.id }).from(products).where(inArray(products.id, unique))
  return found.length === unique.length ? unique : 'missing'
}
