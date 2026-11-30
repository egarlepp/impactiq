import { asc, eq, sql } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import { db } from '../../db/index.js'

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

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Runner = typeof db | Tx

async function orderedIds(run: Runner, table: OrderedTable, productId: string): Promise<string[]> {
  const rows = await run.select({ id: table.id }).from(table)
    .where(eq(table.productId, productId))
    .orderBy(asc(table.position), asc(table.createdAt))
  return rows.map((r) => String(r.id))
}

/** How many items the product has, which is also the next free position. */
export async function countForProduct(table: OrderedTable, productId: string): Promise<number> {
  return (await orderedIds(db, table, productId)).length
}

async function writePositions(tx: Tx, table: OrderedTable, ids: readonly string[]): Promise<void> {
  for (const [index, id] of ids.entries()) {
    await tx.execute(sql`update ${table} set position = ${index} where id = ${id}`)
  }
}

/** Renumbers a product's items 0..n-1 after one was deleted. */
export async function closeGaps(tx: Tx, table: OrderedTable, productId: string): Promise<void> {
  await writePositions(tx, table, await orderedIds(tx, table, productId))
}

/**
 * Saves a new order. `ids` must be exactly the product's items; anything else
 * (a stale list, a repeat, another product's item) changes nothing and returns false.
 */
export async function applyOrder(table: OrderedTable, productId: string, ids: readonly string[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    const have = new Set(await orderedIds(tx, table, productId))
    if (new Set(ids).size !== ids.length || ids.length !== have.size || ids.some((id) => !have.has(id))) return false
    await writePositions(tx, table, ids)
    return true
  })
}

/** Item count per product, for the product picker. Products with none are left out. */
export async function countsByProduct(table: OrderedTable): Promise<{ productId: string; count: number }[]> {
  const rows = await db.select({ productId: table.productId, count: sql<string>`count(*)` }).from(table).groupBy(table.productId)
  return rows.map((r) => ({ productId: String(r.productId), count: Number(r.count) }))
}
