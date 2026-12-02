import { and, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { docChunks, docPages, docSourceProducts, docSources } from '../../../../drizzle/schema.js'
import {
  DOC_SEARCH_LIMIT_DEFAULT, DOC_SEARCH_LIMIT_MAX, DOC_SEARCH_QUERY_MAX, DOC_SNIPPET_END, DOC_SNIPPET_START, type DocSearchHit,
} from '../../../shared/docSources.js'

// Full-text search over copied documentation sections (Postgres tsvector,
// English stemming, no AI call). Headings weigh more than body text.
// `productId` keeps the sources for that product plus the ones for every
// product, and `productIds` does the same for several products (a demo's; an
// empty list leaves only the sources for every product). Without either, every
// enabled source is searched.
//
// Sections containing every word are preferred. When none do, any-word matches
// are returned, best first, because a question asked out loud rarely uses the
// documentation's exact words.

// The same expression as the doc_chunks_search_idx index (migration 0205), so the search uses it.
const VECTOR = sql`(setweight(to_tsvector('english', ${docChunks.heading}), 'A') || setweight(to_tsvector('english', ${docChunks.body}), 'B'))`
const HEADLINE_OPTIONS = `StartSel=${DOC_SNIPPET_START}, StopSel=${DOC_SNIPPET_END}, MaxWords=40, MinWords=15, MaxFragments=2, FragmentDelimiter=" … "`

export interface DocSearchOptions {
  productId?: string
  /** Several products at once; wins over `productId`. */
  productIds?: readonly string[]
  limit?: number
}

const LINKED = sql`EXISTS (SELECT 1 FROM doc_source_products dsp WHERE dsp.source_id = ${docSources.id})`
const linkedTo = (productId: string): SQL => sql`EXISTS (SELECT 1 FROM doc_source_products dsp WHERE dsp.source_id = ${docSources.id} AND dsp.product_id = ${productId}::uuid)`

/** Which sources a search reads. A source left with no product (its products were deleted) is never read. */
function sourceScope(opts: Pick<DocSearchOptions, 'productId' | 'productIds'>): SQL {
  const ids = opts.productIds ?? (opts.productId ? [opts.productId] : null)
  if (ids === null) return sql`(${docSources.allProducts} OR ${LINKED})`
  if (ids.length === 0) return sql`${docSources.allProducts}`
  return sql`(${docSources.allProducts} OR ${sql.join(ids.map(linkedTo), sql` OR `)})`
}

/** Whether any copied page could answer for these products, so a screen offers the search only when it can find something. */
export async function docsAvailable(productIds: readonly string[]): Promise<boolean> {
  const [row] = await db.select({ id: docSources.id }).from(docSources)
    .where(and(eq(docSources.enabled, true), sql`${docSources.pageCount} > 0`, sourceScope({ productIds })))
    .limit(1)
  return !!row
}

/** Which of these products copied documentation covers: the same answer as `docsAvailable([id])` for each, in two queries. */
export async function productsWithDocs(productIds: readonly string[]): Promise<Set<string>> {
  if (productIds.length === 0) return new Set()
  const live = and(eq(docSources.enabled, true), sql`${docSources.pageCount} > 0`)
  const [forAll] = await db.select({ id: docSources.id }).from(docSources).where(and(live, eq(docSources.allProducts, true))).limit(1)
  if (forAll) return new Set(productIds)
  const rows = await db.selectDistinct({ productId: docSourceProducts.productId }).from(docSourceProducts)
    .innerJoin(docSources, eq(docSources.id, docSourceProducts.sourceId))
    .where(and(live, inArray(docSourceProducts.productId, [...productIds])))
  return new Set(rows.map((r) => r.productId))
}

export async function searchDocs(query: string, opts: DocSearchOptions = {}): Promise<DocSearchHit[]> {
  // websearch_to_tsquery joins terms with "&"; the fallback in searchDocPassages() runs the same query with "|",
  // which matches any of them. The text is cast straight back (::tsquery) rather than parsed by to_tsquery, which
  // would stem the already stemmed words again.
  return (await searchDocPassages(query, opts)).map(({ body: _body, ...hit }) => hit)
}

/** A search hit with the section's own text, for a reader that needs more than the highlighted snippet. */
export type DocPassage = DocSearchHit & { body: string }

/** The same search as `searchDocs()`, same order, each hit with its whole section. Still no AI call. */
export async function searchDocPassages(query: string, opts: DocSearchOptions = {}): Promise<DocPassage[]> {
  const q = query.trim().slice(0, DOC_SEARCH_QUERY_MAX)
  if (!q) return []
  const all = await runSearch(sql`websearch_to_tsquery('english', ${q})`, opts)
  if (all.length > 0) return all
  return runSearch(sql`replace(websearch_to_tsquery('english', ${q})::text, ' & ', ' | ')::tsquery`, opts)
}

async function runSearch(tsquery: SQL, opts: DocSearchOptions): Promise<DocPassage[]> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? DOC_SEARCH_LIMIT_DEFAULT), 1), DOC_SEARCH_LIMIT_MAX)
  const forProduct = sourceScope(opts)
  const rows = await db.select({
    chunkId: docChunks.id,
    sourceId: docSources.id,
    sourceName: docSources.name,
    title: docPages.title,
    heading: docChunks.heading,
    url: docPages.url,
    snippet: sql<string>`ts_headline('english', ${docChunks.body}, ${tsquery}, ${HEADLINE_OPTIONS})`,
    body: docChunks.body,
  })
    .from(docChunks)
    .innerJoin(docPages, eq(docPages.id, docChunks.pageId))
    .innerJoin(docSources, eq(docSources.id, docChunks.sourceId))
    .where(and(sql`${VECTOR} @@ ${tsquery}`, eq(docSources.enabled, true), forProduct))
    .orderBy(sql`ts_rank_cd(${VECTOR}, ${tsquery}) DESC`, docChunks.id)
    .limit(limit)
  return rows
}
