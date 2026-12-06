import { Router } from 'express'
import { z } from 'zod'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { demoDiscoveryQuestions, demoOutcomeProducts, demoOutcomes, demoPainProducts, demoPains, productTeams, products } from '../../../drizzle/schema.js'
import { getAccessibleTeamIds } from '../middleware/rbac.js'
import { approvalCaller, newContentColumns, stampShaped } from '../services/playbooks/approval.js'
import { closeGaps, countForProduct } from '../services/demos/ordered.js'
import { logAudit } from '../services/audit/log.js'
import { canDeleteContent } from '../../shared/demoApproval.js'
import {
  DEMO_CONTENT_PER_PRODUCT_MAX, DEMO_HINT_MAX, DEMO_LABEL_MAX, DEMO_OUTCOMES_MAX, DEMO_PAINS_MAX, DEMO_QUESTION_MAX, DISCOVERY_IMPACT_TYPES,
  DISCOVERY_OPTION_IMPACT_MAX, DISCOVERY_OPTION_LABEL_MAX, cleanDiscoveryOptions, discoveryOptionsProblem,
  type DemoDiscoveryQuestion, type DemoOutcome, type DemoPain,
} from '../../shared/demoContent.js'
import { MAX_DEMO_PRODUCTS } from '../../shared/demoPlan.js'

// Adding a discovery question or a pain while planning a demo (v1.536.0,
// docs/demos.md "Content approval"), mounted at /api/demos/content behind the
// Demos switch and the "demos" page key (routes/demos.ts). Anyone who can plan
// a demo for the team can add one for that team's published products. It
// starts approved for App Admins, Team Admins and Leaders and unapproved for
// everyone else, exactly as on the Playbooks pages. An unapproved one can be
// deleted here by its creator, an App Admin or a Team Admin; an approved one
// is managed on its Playbooks page only.
export const demoContentAddRouter = Router()

const uuid = z.string().uuid()
const questionSchema = z.object({
  teamId: uuid,
  productId: uuid,
  question: z.string().trim().min(1).max(DEMO_QUESTION_MAX),
  hint: z.string().trim().max(DEMO_HINT_MAX).default(''),
  options: z.array(z.object({
    label: z.string().max(DISCOVERY_OPTION_LABEL_MAX),
    impactType: z.enum(DISCOVERY_IMPACT_TYPES).default('info'),
    impactText: z.string().max(DISCOVERY_OPTION_IMPACT_MAX).default(''),
  })).max(50),
})
const painSchema = z.object({
  teamId: uuid,
  label: z.string().trim().min(1).max(DEMO_LABEL_MAX),
  productIds: z.array(uuid).min(1).max(MAX_DEMO_PRODUCTS),
})

const fail = (error: string) => ({ data: null, error, meta: {} })
const notFound = fail('errors.not_found')

/** Which of these products the team can plan a demo with: published and assigned to it. */
async function plannable(teamId: string, ids: readonly string[]): Promise<{ id: string; name: string }[]> {
  return db.select({ id: products.id, name: products.name }).from(products)
    .innerJoin(productTeams, eq(productTeams.productId, products.id))
    .where(and(eq(productTeams.teamId, teamId), eq(products.demoStatus, 'published'), inArray(products.id, [...ids])))
}

// POST /api/demos/content/discovery-questions — a new question for one product.
demoContentAddRouter.post('/discovery-questions', async (req, res) => {
  const parsed = questionSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(fail('errors.demos.discovery_invalid')); return }
  const { teamId, productId, question, hint } = parsed.data
  const options = cleanDiscoveryOptions(parsed.data.options)
  if (discoveryOptionsProblem(options)) { res.status(400).json(fail('errors.demos.discovery_invalid')); return }
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(teamId)) { res.status(403).json(fail('errors.forbidden')); return }
  const [product] = await plannable(teamId, [productId])
  if (!product) { res.status(400).json(fail('errors.demos.product_not_available')); return }
  const count = await countForProduct(demoDiscoveryQuestions, productId)
  if (count >= DEMO_CONTENT_PER_PRODUCT_MAX) { res.status(400).json(fail('errors.demos.content_limit')); return }
  const caller = await approvalCaller(req.user!.id)
  const [row] = await db.insert(demoDiscoveryQuestions)
    .values({ productId, position: count, question, hint, options, updatedBy: req.user!.id, ...newContentColumns(caller) })
    .returning()
  await logAudit(req, {
    action: 'demo_discovery.create',
    targetType: 'demo_discovery_question',
    targetId: row!.id,
    meta: { question: row!.question, productId, productName: product.name, source: 'plan_a_demo', approved: row!.approvedAt !== null },
  })
  const shaped: DemoDiscoveryQuestion = {
    id: row!.id, productId: row!.productId, position: row!.position, kind: row!.kind, groupLabel: row!.groupLabel, question: row!.question, hint: row!.hint, options: row!.options,
    updatedAt: row!.updatedAt.toISOString(),
  }
  const [data] = await stampShaped(req, [row!], [shaped])
  res.status(201).json({ data, error: null, meta: {} })
})

// DELETE /api/demos/content/discovery-questions/:id — an unapproved question, by its creator, an App Admin or a Team Admin.
demoContentAddRouter.delete('/discovery-questions/:id', async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [row] = await db.select().from(demoDiscoveryQuestions).where(eq(demoDiscoveryQuestions.id, id.data)).limit(1)
  if (!row) { res.status(404).json(notFound); return }
  const caller = await approvalCaller(req.user!.id)
  if (row.approvedAt !== null || !canDeleteContent(caller, { createdBy: row.createdBy, approved: false })) {
    res.status(403).json(fail('errors.demos.content_not_yours')); return
  }
  await db.transaction(async (tx) => {
    await tx.delete(demoDiscoveryQuestions).where(eq(demoDiscoveryQuestions.id, row.id))
    await closeGaps(tx, demoDiscoveryQuestions, row.productId)
  })
  await logAudit(req, {
    action: 'demo_discovery.delete',
    targetType: 'demo_discovery_question',
    targetId: row.id,
    meta: { question: row.question, productId: row.productId, options: row.options.length, source: 'plan_a_demo' },
  })
  res.json({ data: { id: row.id }, error: null, meta: {} })
})

// POST /api/demos/content/pains — a new pain for the products picked on the form.
demoContentAddRouter.post('/pains', async (req, res) => {
  const parsed = painSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(fail('errors.demos.pain_invalid')); return }
  const { teamId, label } = parsed.data
  const ids = [...new Set(parsed.data.productIds)]
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(teamId)) { res.status(403).json(fail('errors.forbidden')); return }
  if ((await plannable(teamId, ids)).length !== ids.length) { res.status(400).json(fail('errors.demos.product_not_available')); return }
  const [same] = await db.select({ id: demoPains.id }).from(demoPains).where(sql`lower(${demoPains.label}) = ${label.toLowerCase()}`).limit(1)
  if (same) { res.status(409).json(fail('errors.demos.pain_duplicate')); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoPains)
  if (Number(stats?.count ?? 0) >= DEMO_PAINS_MAX) { res.status(400).json(fail('errors.demos.content_limit')); return }
  const caller = await approvalCaller(req.user!.id)
  const row = await db.transaction(async (tx) => {
    const [created] = await tx.insert(demoPains).values({ label, allProducts: false, updatedBy: req.user!.id, ...newContentColumns(caller) }).returning()
    await tx.insert(demoPainProducts).values(ids.map((productId) => ({ painId: created!.id, productId })))
    return created!
  })
  await logAudit(req, {
    action: 'demo_pain.create',
    targetType: 'demo_pain',
    targetId: row.id,
    meta: { label: row.label, allProducts: false, products: ids.length, source: 'plan_a_demo', approved: row.approvedAt !== null },
  })
  const shaped: DemoPain = { id: row.id, label: row.label, allProducts: false, productIds: ids, updatedAt: row.updatedAt.toISOString() }
  const [data] = await stampShaped(req, [row], [shaped])
  res.status(201).json({ data, error: null, meta: {} })
})

// DELETE /api/demos/content/pains/:id — an unapproved pain, by its creator, an App Admin or a Team Admin.
demoContentAddRouter.delete('/pains/:id', async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [row] = await db.select().from(demoPains).where(eq(demoPains.id, id.data)).limit(1)
  if (!row) { res.status(404).json(notFound); return }
  const caller = await approvalCaller(req.user!.id)
  if (row.approvedAt !== null || !canDeleteContent(caller, { createdBy: row.createdBy, approved: false })) {
    res.status(403).json(fail('errors.demos.content_not_yours')); return
  }
  await db.delete(demoPains).where(eq(demoPains.id, row.id))
  await logAudit(req, { action: 'demo_pain.delete', targetType: 'demo_pain', targetId: row.id, meta: { label: row.label, source: 'plan_a_demo' } })
  res.json({ data: { id: row.id }, error: null, meta: {} })
})

// POST /api/demos/content/outcomes — a new outcome (v1.537.0) for the products picked on the form.
demoContentAddRouter.post('/outcomes', async (req, res) => {
  const parsed = painSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(fail('errors.demos.outcome_invalid')); return }
  const { teamId, label } = parsed.data
  const ids = [...new Set(parsed.data.productIds)]
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(teamId)) { res.status(403).json(fail('errors.forbidden')); return }
  if ((await plannable(teamId, ids)).length !== ids.length) { res.status(400).json(fail('errors.demos.product_not_available')); return }
  const [same] = await db.select({ id: demoOutcomes.id }).from(demoOutcomes).where(sql`lower(${demoOutcomes.label}) = ${label.toLowerCase()}`).limit(1)
  if (same) { res.status(409).json(fail('errors.demos.outcome_duplicate')); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoOutcomes)
  if (Number(stats?.count ?? 0) >= DEMO_OUTCOMES_MAX) { res.status(400).json(fail('errors.demos.content_limit')); return }
  const caller = await approvalCaller(req.user!.id)
  const row = await db.transaction(async (tx) => {
    const [created] = await tx.insert(demoOutcomes).values({ label, allProducts: false, updatedBy: req.user!.id, ...newContentColumns(caller) }).returning()
    await tx.insert(demoOutcomeProducts).values(ids.map((productId) => ({ outcomeId: created!.id, productId })))
    return created!
  })
  await logAudit(req, {
    action: 'demo_outcome.create',
    targetType: 'demo_outcome',
    targetId: row.id,
    meta: { label: row.label, allProducts: false, products: ids.length, source: 'plan_a_demo', approved: row.approvedAt !== null },
  })
  const shaped: DemoOutcome = { id: row.id, label: row.label, allProducts: false, productIds: ids, updatedAt: row.updatedAt.toISOString() }
  const [data] = await stampShaped(req, [row], [shaped])
  res.status(201).json({ data, error: null, meta: {} })
})

// DELETE /api/demos/content/outcomes/:id — an unapproved outcome, by its creator, an App Admin or a Team Admin.
demoContentAddRouter.delete('/outcomes/:id', async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [row] = await db.select().from(demoOutcomes).where(eq(demoOutcomes.id, id.data)).limit(1)
  if (!row) { res.status(404).json(notFound); return }
  const caller = await approvalCaller(req.user!.id)
  if (row.approvedAt !== null || !canDeleteContent(caller, { createdBy: row.createdBy, approved: false })) {
    res.status(403).json(fail('errors.demos.content_not_yours')); return
  }
  await db.delete(demoOutcomes).where(eq(demoOutcomes.id, row.id))
  await logAudit(req, { action: 'demo_outcome.delete', targetType: 'demo_outcome', targetId: row.id, meta: { label: row.label, source: 'plan_a_demo' } })
  res.json({ data: { id: row.id }, error: null, meta: {} })
})
