import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  demoOutcomes, demoPains, demoValueStatementLinks, demoValueStatementProducts, demoValueStatements,
} from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { shapeValueStatements } from '../../services/playbooks/scriptLibrary.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import { EXPECTED_OUTCOME_KEYS, isExpectedOutcomeKey } from '../../../shared/demoRecord.js'
import {
  SCRIPT_LIBRARY_MAX, VALUE_KINDS, VALUE_LINKS_MAX, VALUE_STATEMENT_MAX,
} from '../../../shared/demoScriptLibrary.js'

// Playbooks → Value Statements (v1.543.0, docs/demos.md): what the buyer gains,
// said as a business or a technology statement and tied to the pains it
// answers and the outcomes it serves (demo_value_statement_links). For every
// product or the products a statement names, like a pain. Needs the Playbooks
// page key, refused while Demos is off.
export const demoValueStatementsRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const statement = z.string().trim().min(1).max(VALUE_STATEMENT_MAX)
const kind = z.enum(VALUE_KINDS)
const productIds = z.array(uuid).max(500)
const links = z.object({
  painIds: z.array(uuid).max(VALUE_LINKS_MAX).default([]),
  outcomeKeys: z.array(z.enum(EXPECTED_OUTCOME_KEYS)).max(EXPECTED_OUTCOME_KEYS.length).default([]),
  outcomeIds: z.array(uuid).max(VALUE_LINKS_MAX).default([]),
})
const createSchema = z.object({ statement, kind: kind.default('business'), links: links.optional(), allProducts: z.boolean().default(true), productIds: productIds.default([]) })
const patchSchema = z.object({ statement, kind, links, scope: z.object({ allProducts: z.boolean(), productIds }) }).partial()

const invalid = { data: null, error: 'errors.demos.value_statement_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.value_statement_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const productMissing = { data: null, error: 'errors.demos.product_not_found', meta: {} }

type Links = z.infer<typeof links>
type Tie = Omit<typeof demoValueStatementLinks.$inferInsert, 'valueId' | 'id'>

/** What to tie a statement to: only pains and outcomes that exist, each once. Read before the save's transaction opens. */
async function tiesFor(wanted: Links): Promise<Tie[]> {
  const painIds = [...new Set(wanted.painIds)]
  const outcomeIds = [...new Set(wanted.outcomeIds)]
  const [pains, outcomes] = await Promise.all([
    painIds.length === 0 ? [] : db.select({ id: demoPains.id }).from(demoPains).where(inArray(demoPains.id, painIds)),
    outcomeIds.length === 0 ? [] : db.select({ id: demoOutcomes.id }).from(demoOutcomes).where(inArray(demoOutcomes.id, outcomeIds)),
  ])
  return [
    ...pains.map((p) => ({ painId: p.id })),
    ...outcomes.map((o) => ({ outcomeId: o.id })),
    ...[...new Set(wanted.outcomeKeys)].filter(isExpectedOutcomeKey).map((outcomeKey) => ({ outcomeKey })),
  ]
}

async function taken(value: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${demoValueStatements.statement}) = ${value.toLowerCase()}`
  const rows = await db.select({ id: demoValueStatements.id }).from(demoValueStatements)
    .where(exceptId ? and(same, ne(demoValueStatements.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

demoValueStatementsRoutes.get('/demo-value-statements', ...gate, async (req, res) => {
  const rows = await db.select().from(demoValueStatements).orderBy(asc(demoValueStatements.kind), asc(sql`lower(${demoValueStatements.statement})`))
  res.json({ data: await stampShaped(req, rows, await shapeValueStatements(rows)), error: null, meta: {} })
})

demoValueStatementsRoutes.post('/demo-value-statements', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { allProducts } = parsed.data
  const linked = await scopeProductIds(allProducts, parsed.data.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (await taken(parsed.data.statement)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoValueStatements)
  if (Number(stats?.count ?? 0) >= SCRIPT_LIBRARY_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const approval = await newContentFor(req)
  const ties = parsed.data.links ? await tiesFor(parsed.data.links) : []
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(demoValueStatements)
      .values({ statement: parsed.data.statement, kind: parsed.data.kind, allProducts, updatedBy: req.user!.id, ...approval }).returning()
    if (linked.length > 0) await tx.insert(demoValueStatementProducts).values(linked.map((productId) => ({ valueId: row!.id, productId })))
    if (ties.length > 0) await tx.insert(demoValueStatementLinks).values(ties.map((tie) => ({ ...tie, valueId: row!.id })))
    return row!
  })
  await logAudit(req, { action: 'demo_value_statement.create', targetType: 'demo_value_statement', targetId: inserted.id, meta: { kind: inserted.kind, allProducts, products: linked.length } })
  const [data] = await stampShaped(req, [inserted], await shapeValueStatements([inserted]))
  res.status(201).json({ data, error: null, meta: {} })
})

demoValueStatementsRoutes.patch('/demo-value-statements/:id', ...gate, contentWriteGuard(demoValueStatements, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const { scope } = parsed.data
  const linked = scope === undefined ? undefined : await scopeProductIds(scope.allProducts, scope.productIds)
  if (linked === 'none') { res.status(400).json(invalid); return }
  if (linked === 'missing') { res.status(404).json(productMissing); return }
  if (parsed.data.statement !== undefined && await taken(parsed.data.statement, id.data)) { res.status(409).json(duplicate); return }
  const changes = definedEntries({ statement: parsed.data.statement, kind: parsed.data.kind, allProducts: scope?.allProducts })
  const ties = parsed.data.links === undefined ? undefined : await tiesFor(parsed.data.links)
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(demoValueStatements)
      .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(demoValueStatements.id, id.data)).returning()
    if (!row) return null
    if (linked !== undefined) {
      await tx.delete(demoValueStatementProducts).where(eq(demoValueStatementProducts.valueId, row.id))
      if (linked.length > 0) await tx.insert(demoValueStatementProducts).values(linked.map((productId) => ({ valueId: row.id, productId })))
    }
    if (ties !== undefined) {
      await tx.delete(demoValueStatementLinks).where(eq(demoValueStatementLinks.valueId, row.id))
      if (ties.length > 0) await tx.insert(demoValueStatementLinks).values(ties.map((tie) => ({ ...tie, valueId: row.id })))
    }
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'demo_value_statement.update', targetType: 'demo_value_statement', targetId: updated.id,
    meta: { fields: [...Object.keys(changes), ...(linked === undefined ? [] : ['productIds']), ...(ties === undefined ? [] : ['links'])] },
  })
  const [data] = await stampShaped(req, [updated], await shapeValueStatements([updated]))
  res.json({ data, error: null, meta: {} })
})

demoValueStatementsRoutes.delete('/demo-value-statements/:id', ...gate, contentWriteGuard(demoValueStatements, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoValueStatements).where(eq(demoValueStatements.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_value_statement.delete', targetType: 'demo_value_statement', targetId: deleted.id, meta: { statement: deleted.statement.slice(0, 120) } })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})
