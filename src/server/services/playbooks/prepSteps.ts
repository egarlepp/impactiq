import { asc, eq, inArray, isNotNull } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoPrepStepProducts, demoPrepSteps, demoProducts, products } from '../../../../drizzle/schema.js'
import { checksForProducts, type DemoPrepStep, type DemoRunCheck } from '../../../shared/demoPrepSteps.js'

// Playbooks → Before You Share (v1.638.0): the rows as the routes send them, and the approved
// ones the Green room shows for a demo.

type PrepRow = typeof demoPrepSteps.$inferSelect

export const prepStepOrder = [asc(demoPrepSteps.position), asc(demoPrepSteps.createdAt)]

/** Rows with their product ids (none for a step for every demo). */
export async function prepStepShapes(rows: readonly PrepRow[]): Promise<Omit<DemoPrepStep, 'approval'>[]> {
  if (rows.length === 0) return []
  const links = await db.select().from(demoPrepStepProducts).where(inArray(demoPrepStepProducts.stepId, rows.map((r) => r.id)))
  const byStep = new Map<string, string[]>()
  for (const link of links) byStep.set(link.stepId, [...(byStep.get(link.stepId) ?? []), link.productId])
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    label: r.label,
    allProducts: r.allProducts,
    productIds: r.allProducts ? [] : byStep.get(r.id) ?? [],
    position: r.position,
    updatedAt: r.updatedAt.toISOString(),
  }))
}

/** The approved checklist for a demo, in list order. */
export async function checksForDemo(demoId: string): Promise<DemoRunCheck[]> {
  const [rows, demoProductRows] = await Promise.all([
    db.select().from(demoPrepSteps).where(isNotNull(demoPrepSteps.approvedAt)).orderBy(...prepStepOrder),
    db.select({ id: products.id, name: products.name }).from(demoProducts)
      .innerJoin(products, eq(products.id, demoProducts.productId))
      .where(eq(demoProducts.demoId, demoId)).orderBy(asc(demoProducts.position)),
  ])
  return checksForProducts(await prepStepShapes(rows), demoProductRows)
}
