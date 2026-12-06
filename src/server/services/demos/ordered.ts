import { asc, eq, isNull, sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import { db } from '../../db/index.js'
import { ALL_PRODUCTS_ID } from '../../../shared/demoContent.js'

// Demo content kept as a product's ordered list (discovery questions,
// objections): `position` is 0..n-1 within the product and is rewritten on
// every add, delete and reorder, so it never has gaps. No unique index backs
// it, because a reorder updates rows one at a time.
export type OrderedTable = PgTable & {
  id: AnyPgColumn
  productId: AnyPgColumn
  position: AnyPgColumn
  createdAt: AnyPgColumn
}

/** A product's id, or null for the list kept for All products (v1.541.0). */
export type ProductScope = string | null

/** The rows of one list: a product's, or the All products one. */
export function inScope(table: OrderedTable, productId: ProductScope): SQL {
  return productId === null ? isNull(table.productId) : eq(table.productId, productId)
}

/** Reads a `productId` sent by a Playbooks page: a product's id, or 'all'. Undefined when it is neither. */
export function parseProductScope(value: unknown): ProductScope | undefined {
  if (value === ALL_PRODUCTS_ID) return null
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : undefined
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Runner = typeof db | Tx

async function orderedIds(run: Runner, table: OrderedTable, productId: ProductScope): Promise<string[]> {
  const rows = await run.select({ id: table.id }).from(table)
    .where(inScope(table, productId))
    .orderBy(asc(table.position), asc(table.createdAt))
  return rows.map((r) => String(r.id))
}

/** How many items the product has, which is also the next free position. */
export async function countForProduct(table: OrderedTable, productId: ProductScope): Promise<number> {
  return (await orderedIds(db, table, productId)).length
}

async function writePositions(tx: Tx, table: OrderedTable, ids: readonly string[]): Promise<void> {
  for (const [index, id] of ids.entries()) {
    await tx.execute(sql`update ${table} set position = ${index} where id = ${id}`)
  }
}

/** Renumbers a product's items 0..n-1 after one was deleted. */
export async function closeGaps(tx: Tx, table: OrderedTable, productId: ProductScope): Promise<void> {
  await writePositions(tx, table, await orderedIds(tx, table, productId))
}

/**
 * Saves a new order. `ids` must be exactly the product's items; anything else
 * (a stale list, a repeat, another product's item) changes nothing and returns false.
 */
export async function applyOrder(table: OrderedTable, productId: ProductScope, ids: readonly string[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    const have = new Set(await orderedIds(tx, table, productId))
    if (new Set(ids).size !== ids.length || ids.length !== have.size || ids.some((id) => !have.has(id))) return false
    await writePositions(tx, table, ids)
    return true
  })
}

/** Item count per product, for the product picker; All products is counted under 'all'. Lists with none are left out. */
export async function countsByProduct(table: OrderedTable): Promise<{ productId: string; count: number }[]> {
  const rows = await db.select({ productId: table.productId, count: sql<string>`count(*)` }).from(table).groupBy(table.productId)
  return rows.map((r) => ({ productId: r.productId === null ? ALL_PRODUCTS_ID : String(r.productId), count: Number(r.count) }))
}
