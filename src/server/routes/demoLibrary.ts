import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  demoCompetitorCards, demoDiscoveryQuestions, demoObjections, demoOutcomes, demoRescueAnswerProducts, demoRescueAnswers, demoSteps, productTeams, products,
} from '../../../drizzle/schema.js'
import { getAccessibleTeamIds } from '../middleware/rbac.js'
import { rateLimit } from '../middleware/rate-limit.js'
import { productsWithDocs, searchDocs } from '../services/docSources/search.js'
import { approvedScriptLibrary } from '../services/playbooks/scriptLibrary.js'
import { approvedUseCases, stepsOfferedFor } from '../services/playbooks/useCases.js'
import { libraryItemsForProducts } from '../../shared/demoScriptLibrary.js'
import { DEMO_LIBRARY_DOC_HITS, DEMO_LIBRARY_QUERY_MAX, type DemoLibraryProduct, type DemoLibraryRescue } from '../../shared/demoLibrary.js'

// The Demo Library (docs/demos.md, phase 3), mounted at /api/demos/library
// behind the Demos switch and the "demos" page key (routes/demos.ts). Read
// only: a team's published products with all of their demo content. Draft and
// retired products are never sent, the same as on the Plan a Demo form.
// No AI call anywhere: the content is searched in the browser, and the copied
// documentation (v1.512.0) with Postgres full-text search.
export const demoLibraryRouter = Router()

const uuid = z.string().uuid()

// GET /api/demos/library/docs?teamId=&productId=&q= — the library's search
// carried into the copied documentation: the sources for one published product
// of the team (plus the ones for every product), or without `productId` for all
// of the team's published products. Asked for on a click or Enter, never while
// typing.
const docSearchLimit = rateLimit({ windowMs: 60_000, max: 40, keyFn: (req) => req.user!.id })
demoLibraryRouter.get('/docs', docSearchLimit, async (req, res) => {
  const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
  const parsed = z.object({
    teamId: uuid,
    productId: uuid.optional(),
    q: z.string().trim().min(1).max(DEMO_LIBRARY_QUERY_MAX),
  }).safeParse({ teamId: str(req.query.teamId), productId: str(req.query.productId), q: str(req.query.q) })
  if (!parsed.success) { res.status(400).json({ data: null, error: 'errors.demos.demo_invalid', meta: {} }); return }
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(parsed.data.teamId)) {
    res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} })
    return
  }
  const published = await publishedProductIds(parsed.data.teamId)
  // Only a product the library shows this team: a draft, retired or other team's product answers like a missing one.
  if (parsed.data.productId && !published.includes(parsed.data.productId)) {
    res.status(404).json({ data: null, error: 'errors.not_found', meta: {} })
    return
  }
  const productIds = parsed.data.productId ? [parsed.data.productId] : published
  res.json({ data: await searchDocs(parsed.data.q, { productIds, limit: DEMO_LIBRARY_DOC_HITS }), error: null, meta: {} })
})

/** The ids of a team's published products: all the library and its documentation search cover. */
export async function publishedProductIds(teamId: string): Promise<string[]> {
  return (await db.select({ id: products.id }).from(products)
    .innerJoin(productTeams, eq(productTeams.productId, products.id))
    .where(and(eq(productTeams.teamId, teamId), eq(products.demoStatus, 'published')))).map((p) => p.id)
}

// GET /api/demos/library?teamId=
demoLibraryRouter.get('/', async (req, res) => {
  const raw = req.query.teamId
  const teamId = uuid.safeParse(typeof raw === 'string' ? raw : undefined)
  if (!teamId.success) { res.status(400).json({ data: null, error: 'errors.demos.demo_invalid', meta: {} }); return }
  if (!(await getAccessibleTeamIds(req.user!.id)).includes(teamId.data)) {
    res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} })
    return
  }
  res.json({ data: await buildDemoLibrary(teamId.data), error: null, meta: {} })
})

/**
 * A team's library: its published products with their approved demo content. The caller checks the team first.
 * Also read by the MCP server's playbooks.search (routes/mcpDemos.ts, v1.556.0), so both answer the same.
 */
export async function buildDemoLibrary(teamId: string): Promise<DemoLibraryProduct[]> {
  const productRows = await db.select({
    id: products.id, name: products.name, icon: products.icon, iconColor: products.iconColor,
    tagline: products.tagline, family: products.family, moduleLabel: products.moduleLabel, closingQuestion: products.closingQuestion,
  }).from(products)
    .innerJoin(productTeams, eq(productTeams.productId, products.id))
    .where(and(eq(productTeams.teamId, teamId), eq(products.demoStatus, 'published')))
    .orderBy(asc(products.name))
  const ids = productRows.map((p) => p.id)
  if (ids.length === 0) return []

  const [steps, discovery, objections, competitors, answers, answerLinks, withDocs, script, useCases, addedOutcomes] = await Promise.all([
    db.select().from(demoSteps).where(stepsOfferedFor(ids)).orderBy(asc(demoSteps.position)),
    db.select().from(demoDiscoveryQuestions).where(and(or(inArray(demoDiscoveryQuestions.productId, ids), isNull(demoDiscoveryQuestions.productId)), isNotNull(demoDiscoveryQuestions.approvedAt))).orderBy(asc(demoDiscoveryQuestions.position)),
    db.select().from(demoObjections).where(and(or(inArray(demoObjections.productId, ids), isNull(demoObjections.productId)), isNotNull(demoObjections.approvedAt))).orderBy(asc(demoObjections.position)),
    db.select().from(demoCompetitorCards).where(and(or(inArray(demoCompetitorCards.productId, ids), isNull(demoCompetitorCards.productId)), isNotNull(demoCompetitorCards.approvedAt))).orderBy(asc(demoCompetitorCards.position)),
    db.select({
      id: demoRescueAnswers.id, question: demoRescueAnswers.question, answer: demoRescueAnswers.answer,
      keywords: demoRescueAnswers.keywords, allProducts: demoRescueAnswers.allProducts,
    }).from(demoRescueAnswers).where(isNotNull(demoRescueAnswers.approvedAt)).orderBy(asc(demoRescueAnswers.question)),
    db.select().from(demoRescueAnswerProducts).where(inArray(demoRescueAnswerProducts.productId, ids)),
    productsWithDocs(ids),
    approvedScriptLibrary(),
    approvedUseCases(ids),
    db.select({ id: demoOutcomes.id, label: demoOutcomes.label }).from(demoOutcomes).where(isNotNull(demoOutcomes.approvedAt)),
  ])
  const outcomeLabel = new Map(addedOutcomes.map((o) => [o.id, o.label]))
  const iso = <T extends { updatedAt: Date }>(r: T): Omit<T, 'updatedAt'> & { updatedAt: string } => ({ ...r, updatedAt: r.updatedAt.toISOString() })
  const linked = new Map<string, Set<string>>()
  for (const l of answerLinks) linked.set(l.productId, (linked.get(l.productId) ?? new Set()).add(l.answerId))
  // An answer left with no product (its products were deleted) is not for every product, so it is not offered.
  const rescueFor = (productId: string): DemoLibraryRescue[] => answers
    .filter((a) => a.allProducts || linked.get(productId)?.has(a.id))
    .map((a) => ({ id: a.id, question: a.question, answer: a.answer, keywords: a.keywords }))

  const data: DemoLibraryProduct[] = productRows.map((p) => {
    const valueStatements = libraryItemsForProducts(script.valueStatements, [p.id])
    const stories = libraryItemsForProducts(script.stories, [p.id])
    const openQuestions = libraryItemsForProducts(script.openQuestions, [p.id])
    // A use case names only what the library shows for this product: approved, and offered for it.
    const offered = (ids: readonly string[], list: readonly { id: string }[]) => ids.filter((id) => list.some((x) => x.id === id))
    const forUseCase = <T extends { allProducts: boolean }>(u: { productId: string | null }, list: readonly T[]): readonly T[] => (u.productId === null ? list.filter((x) => x.allProducts) : list)
    return {
      ...p,
      // The use cases kept for All products come first, as a demo tells them (v1.585.0).
      useCases: [...useCases.filter((u) => u.productId === null), ...useCases.filter((u) => u.productId === p.id)].map((u) => ({
        id: u.id, title: u.title, goal: u.goal, successSignal: u.successSignal, outcomeKeys: u.outcomeKeys,
        outcomeLabels: u.outcomeIds.flatMap((id) => { const l = outcomeLabel.get(id); return l === undefined ? [] : [l] }),
        // One kept for All products draws only on what is itself for every product.
        valueIds: offered(u.valueIds, forUseCase(u, valueStatements)), storyIds: offered(u.storyIds, forUseCase(u, stories)), questionIds: offered(u.questionIds, forUseCase(u, openQuestions)),
      })),
      steps: [...steps.filter((s) => s.productId === null), ...steps.filter((s) => s.productId === p.id)].map((s) => iso(s)),
      discovery: [...discovery.filter((q) => q.productId === p.id), ...discovery.filter((q) => q.productId === null)].map((q) => iso(q)),
      objections: [...objections.filter((o) => o.productId === p.id), ...objections.filter((o) => o.productId === null)].map((o) => iso(o)),
      competitors: [...competitors.filter((c) => c.productId === p.id), ...competitors.filter((c) => c.productId === null)].map((c) => iso(c)),
      rescue: rescueFor(p.id),
      valueStatements: valueStatements.map((v) => ({
        id: v.id, statement: v.statement, kind: v.kind, outcomeKeys: v.outcomeKeys, painLabels: v.painLabels, outcomeLabels: v.outcomeLabels,
      })),
      stories: stories.map((x) => ({
        id: x.id, title: x.title, customerProfile: x.customerProfile, situation: x.situation, approach: x.approach, result: x.result,
      })),
      openQuestions: openQuestions.map((q) => ({ id: q.id, question: q.question, groupLabel: q.groupLabel })),
      docs: withDocs.has(p.id),
    }
  })
  return data
}
