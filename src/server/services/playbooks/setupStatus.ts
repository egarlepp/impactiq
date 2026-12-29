import { and, asc, count, eq, isNotNull, ne } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import { db } from '../../db/index.js'
import {
  demoCompetitorCards, demoDiscoveryQuestions, demoObjections, demoOpenQuestionProducts, demoOpenQuestions,
  demoOutcomeProducts, demoOutcomes, demoPainProducts, demoPains, demoPrepSteps, demoRescueAnswerProducts, demoRescueAnswers,
  demoReviewChoices, demoRoles, demoSteps, demoStories, demoStoryProducts, demoUseCases, demoValueStatementProducts,
  demoValueStatements, docSources, productTeams, products, teamActivityTypes,
} from '../../../../drizzle/schema.js'
import { isDemosEnabled } from '../demos/settings.js'
import {
  emptyContentCounts, type PlaybookSetupStatus, type SetupContentCounts, type SetupContentKey, type SetupProduct,
} from '../../../shared/playbookSetup.js'

// Playbooks → Setup Guide and the Demo Readiness table (v1.591.0, src/shared/playbookSetup.ts): counts of
// approved content across the whole install, by product. Reads only; no AI call, nothing stored.

interface Tally {
  /** Approved rows per product (rows kept for All products are not in it). */
  own: Map<string, number>
  shared: number
  total: number
}

/** Content whose rows carry one product id, null meaning All products. */
async function byProductColumn(table: PgTable, productId: AnyPgColumn, approvedAt: AnyPgColumn): Promise<Tally> {
  const rows = await db.select({ productId, n: count() }).from(table).where(isNotNull(approvedAt)).groupBy(productId)
  const tally: Tally = { own: new Map(), shared: 0, total: 0 }
  for (const r of rows) {
    const n = Number(r.n)
    tally.total += n
    if (r.productId === null) tally.shared += n
    else tally.own.set(String(r.productId), n)
  }
  return tally
}

/** Content kept for All products (all_products) or for the products in a link table. */
async function byProductLinks(
  item: { table: PgTable; id: AnyPgColumn; approvedAt: AnyPgColumn; allProducts: AnyPgColumn },
  link: { table: PgTable; itemId: AnyPgColumn; productId: AnyPgColumn },
): Promise<Tally> {
  const [own, totals] = await Promise.all([
    db.select({ productId: link.productId, n: count() }).from(link.table)
      .innerJoin(item.table, eq(item.id, link.itemId))
      .where(and(isNotNull(item.approvedAt), eq(item.allProducts, false)))
      .groupBy(link.productId),
    db.select({ allProducts: item.allProducts, n: count() }).from(item.table)
      .where(isNotNull(item.approvedAt)).groupBy(item.allProducts),
  ])
  const tally: Tally = { own: new Map(own.map((r) => [String(r.productId), Number(r.n)])), shared: 0, total: 0 }
  for (const r of totals) {
    tally.total += Number(r.n)
    if (r.allProducts === true) tally.shared += Number(r.n)
  }
  return tally
}

async function approvedCount(table: PgTable, approvedAt: AnyPgColumn): Promise<number> {
  const [row] = await db.select({ n: count() }).from(table).where(isNotNull(approvedAt))
  return Number(row?.n ?? 0)
}

export async function playbookSetupStatus(): Promise<PlaybookSetupStatus> {
  const [
    demosEnabled, demoTypes, productRows, teamLinks,
    useCases, steps, discovery, objections, competitors,
    pains, outcomes, valueStatements, stories, openQuestions, rescue,
    personas, prepSteps, docs, reviewChoices,
  ] = await Promise.all([
    isDemosEnabled(),
    db.select({ n: count() }).from(teamActivityTypes).where(and(eq(teamActivityTypes.isDemoType, true), eq(teamActivityTypes.isActive, true))),
    // Retired and inactive products are not offered for demos, so they are not set up either.
    db.select({ id: products.id, name: products.name, icon: products.icon, iconColor: products.iconColor, demoStatus: products.demoStatus })
      .from(products).where(and(eq(products.isActive, true), ne(products.demoStatus, 'retired'))).orderBy(asc(products.name)),
    db.select({ productId: productTeams.productId, n: count() }).from(productTeams).groupBy(productTeams.productId),
    byProductColumn(demoUseCases, demoUseCases.productId, demoUseCases.approvedAt),
    byProductColumn(demoSteps, demoSteps.productId, demoSteps.approvedAt),
    byProductColumn(demoDiscoveryQuestions, demoDiscoveryQuestions.productId, demoDiscoveryQuestions.approvedAt),
    byProductColumn(demoObjections, demoObjections.productId, demoObjections.approvedAt),
    byProductColumn(demoCompetitorCards, demoCompetitorCards.productId, demoCompetitorCards.approvedAt),
    byProductLinks(
      { table: demoPains, id: demoPains.id, approvedAt: demoPains.approvedAt, allProducts: demoPains.allProducts },
      { table: demoPainProducts, itemId: demoPainProducts.painId, productId: demoPainProducts.productId },
    ),
    byProductLinks(
      { table: demoOutcomes, id: demoOutcomes.id, approvedAt: demoOutcomes.approvedAt, allProducts: demoOutcomes.allProducts },
      { table: demoOutcomeProducts, itemId: demoOutcomeProducts.outcomeId, productId: demoOutcomeProducts.productId },
    ),
    byProductLinks(
      { table: demoValueStatements, id: demoValueStatements.id, approvedAt: demoValueStatements.approvedAt, allProducts: demoValueStatements.allProducts },
      { table: demoValueStatementProducts, itemId: demoValueStatementProducts.valueId, productId: demoValueStatementProducts.productId },
    ),
    byProductLinks(
      { table: demoStories, id: demoStories.id, approvedAt: demoStories.approvedAt, allProducts: demoStories.allProducts },
      { table: demoStoryProducts, itemId: demoStoryProducts.storyId, productId: demoStoryProducts.productId },
    ),
    byProductLinks(
      { table: demoOpenQuestions, id: demoOpenQuestions.id, approvedAt: demoOpenQuestions.approvedAt, allProducts: demoOpenQuestions.allProducts },
      { table: demoOpenQuestionProducts, itemId: demoOpenQuestionProducts.questionId, productId: demoOpenQuestionProducts.productId },
    ),
    byProductLinks(
      { table: demoRescueAnswers, id: demoRescueAnswers.id, approvedAt: demoRescueAnswers.approvedAt, allProducts: demoRescueAnswers.allProducts },
      { table: demoRescueAnswerProducts, itemId: demoRescueAnswerProducts.answerId, productId: demoRescueAnswerProducts.productId },
    ),
    approvedCount(demoRoles, demoRoles.approvedAt),
    approvedCount(demoPrepSteps, demoPrepSteps.approvedAt),
    db.select({ n: count() }).from(docSources).where(eq(docSources.enabled, true)),
    db.select({ kind: demoReviewChoices.kind, n: count() }).from(demoReviewChoices)
      .where(isNotNull(demoReviewChoices.approvedAt)).groupBy(demoReviewChoices.kind),
  ])

  const tallies: Record<SetupContentKey, Tally> = {
    useCases, steps, discovery, pains, outcomes, valueStatements, stories, openQuestions, objections, competitors, rescue,
  }
  const pick = (f: (t: Tally) => number): SetupContentCounts => {
    const out = emptyContentCounts()
    for (const key of Object.keys(tallies) as SetupContentKey[]) out[key] = f(tallies[key])
    return out
  }
  const teamCounts = new Map(teamLinks.map((r) => [r.productId, Number(r.n)]))
  const kinds = new Map(reviewChoices.map((r) => [r.kind, Number(r.n)]))
  const productList: SetupProduct[] = productRows.map((p) => ({
    id: p.id,
    name: p.name,
    icon: p.icon,
    iconColor: p.iconColor,
    demoStatus: p.demoStatus,
    teamCount: teamCounts.get(p.id) ?? 0,
    own: pick((t) => t.own.get(p.id) ?? 0),
  }))
  return {
    demosEnabled,
    demoTypeCount: Number(demoTypes[0]?.n ?? 0),
    products: productList,
    shared: pick((t) => t.shared),
    totals: pick((t) => t.total),
    personas,
    prepSteps,
    docSources: Number(docs[0]?.n ?? 0),
    reviewChoices: {
      assessment: kinds.get('assessment') ?? 0,
      sentiment: kinds.get('sentiment') ?? 0,
      nextStep: kinds.get('next_step') ?? 0,
      followUp: kinds.get('follow_up') ?? 0,
    },
  }
}
