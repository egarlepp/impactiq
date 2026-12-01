import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  demoCompetitorCards, demoDiscoveryQuestions, demoObjections, demoRescueAnswerProducts, demoRescueAnswers, demoSteps, productTeams, products,
} from '../../../drizzle/schema.js'
import { getAccessibleTeamIds } from '../middleware/rbac.js'
import type { DemoLibraryProduct, DemoLibraryRescue } from '../../shared/demoLibrary.js'

// The Demo Library (docs/demos.md, phase 3), mounted at /api/demos/library
// behind the Demos switch and the "demos" page key (routes/demos.ts). Read
// only: a team's published products with all of their demo content. Draft and
// retired products are never sent, the same as on the Plan a Demo form.
export const demoLibraryRouter = Router()

const uuid = z.string().uuid()

// GET /api/demos/library?teamId=
demoLibraryRouter.get('/', async (req, res) => {
  const raw = req.query.teamId
  const teamId = uuid.safeParse(typeof raw === 'string' ? raw : undefined)
  if (!teamId.success) { res.status(400).json({ data: null, error: 'errors.demos.demo_invalid', meta: {} }); return }
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(teamId.data)) {
    res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} })
    return
  }
  const productRows = await db.select({
    id: products.id, name: products.name, icon: products.icon, iconColor: products.iconColor,
    tagline: products.tagline, family: products.family, moduleLabel: products.moduleLabel, closingQuestion: products.closingQuestion,
  }).from(products)
    .innerJoin(productTeams, eq(productTeams.productId, products.id))
    .where(and(eq(productTeams.teamId, teamId.data), eq(products.demoStatus, 'published')))
    .orderBy(asc(products.name))
  const ids = productRows.map((p) => p.id)
  if (ids.length === 0) { res.json({ data: [], error: null, meta: {} }); return }

  const [steps, discovery, objections, competitors, answers, answerLinks] = await Promise.all([
    db.select().from(demoSteps).where(inArray(demoSteps.productId, ids)).orderBy(asc(demoSteps.position)),
    db.select().from(demoDiscoveryQuestions).where(inArray(demoDiscoveryQuestions.productId, ids)).orderBy(asc(demoDiscoveryQuestions.position)),
    db.select().from(demoObjections).where(inArray(demoObjections.productId, ids)).orderBy(asc(demoObjections.position)),
    db.select().from(demoCompetitorCards).where(inArray(demoCompetitorCards.productId, ids)).orderBy(asc(demoCompetitorCards.position)),
    db.select({
      id: demoRescueAnswers.id, question: demoRescueAnswers.question, answer: demoRescueAnswers.answer,
      keywords: demoRescueAnswers.keywords, allProducts: demoRescueAnswers.allProducts,
    }).from(demoRescueAnswers).orderBy(asc(demoRescueAnswers.question)),
    db.select().from(demoRescueAnswerProducts).where(inArray(demoRescueAnswerProducts.productId, ids)),
  ])
  const iso = <T extends { updatedAt: Date }>(r: T): Omit<T, 'updatedAt'> & { updatedAt: string } => ({ ...r, updatedAt: r.updatedAt.toISOString() })
  const linked = new Map<string, Set<string>>()
  for (const l of answerLinks) linked.set(l.productId, (linked.get(l.productId) ?? new Set()).add(l.answerId))
  // An answer left with no product (its products were deleted) is not for every product, so it is not offered.
  const rescueFor = (productId: string): DemoLibraryRescue[] => answers
    .filter((a) => a.allProducts || linked.get(productId)?.has(a.id))
    .map((a) => ({ id: a.id, question: a.question, answer: a.answer, keywords: a.keywords }))

  const data: DemoLibraryProduct[] = productRows.map((p) => ({
    ...p,
    steps: steps.filter((s) => s.productId === p.id).map((s) => iso(s)),
    discovery: discovery.filter((q) => q.productId === p.id).map((q) => iso(q)),
    objections: objections.filter((o) => o.productId === p.id).map((o) => iso(o)),
    competitors: competitors.filter((c) => c.productId === p.id).map((c) => iso(c)),
    rescue: rescueFor(p.id),
  }))
  res.json({ data, error: null, meta: {} })
})
