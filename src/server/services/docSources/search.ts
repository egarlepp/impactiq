import { and, eq, sql, type SQL } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { docChunks, docPages, docSources } from '../../../../drizzle/schema.js'
import {
  DOC_SEARCH_LIMIT_DEFAULT, DOC_SEARCH_LIMIT_MAX, DOC_SEARCH_QUERY_MAX, DOC_SNIPPET_END, DOC_SNIPPET_START, type DocSearchHit,
} from '../../../shared/docSources.js'

// Full-text search over copied documentation sections (Postgres tsvector,
// English stemming, no AI call). Headings weigh more than body text.
// `productId` keeps the sources for that product plus the ones for every
// product; without it every enabled source is searched.
//
// Sections containing every word are preferred. When none do, any-word matches
// are returned, best first, because a question asked out loud rarely uses the
// documentation's exact words.

// The same expression as the doc_chunks_search_idx index (migration 0205), so the search uses it.
const VECTOR = sql`(setweight(to_tsvector('english', ${docChunks.heading}), 'A') || setweight(to_tsvector('english', ${docChunks.body}), 'B'))`
const HEADLINE_OPTIONS = `StartSel=${DOC_SNIPPET_START}, StopSel=${DOC_SNIPPET_END}, MaxWords=40, MinWords=15, MaxFragments=2, FragmentDelimiter=" … "`

export interface DocSearchOptions {
  productId?: string
  limit?: number
}

export async function searchDocs(query: string, opts: DocSearchOptions = {}): Promise<DocSearchHit[]> {
  const q = query.trim().slice(0, DOC_SEARCH_QUERY_MAX)
  if (!q) return []
  const all = await runSearch(sql`websearch_to_tsquery('english', ${q})`, opts)
  if (all.length > 0) return all
  // websearch_to_tsquery joins terms with "&"; the same query with "|" matches any of them. The text is cast
  // straight back (::tsquery) rather than parsed by to_tsquery, which would stem the already stemmed words again.
  return runSearch(sql`replace(websearch_to_tsquery('english', ${q})::text, ' & ', ' | ')::tsquery`, opts)
}

async function runSearch(tsquery: SQL, opts: DocSearchOptions): Promise<DocSearchHit[]> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? DOC_SEARCH_LIMIT_DEFAULT), 1), DOC_SEARCH_LIMIT_MAX)
  const forProduct = opts.productId
    ? sql`(${docSources.allProducts} OR EXISTS (SELECT 1 FROM doc_source_products dsp WHERE dsp.source_id = ${docSources.id} AND dsp.product_id = ${opts.productId}::uuid))`
    : sql`(${docSources.allProducts} OR EXISTS (SELECT 1 FROM doc_source_products dsp WHERE dsp.source_id = ${docSources.id}))`
  const rows = await db.select({
    chunkId: docChunks.id,
    sourceId: docSources.id,
    sourceName: docSources.name,
    title: docPages.title,
    heading: docChunks.heading,
    url: docPages.url,
    snippet: sql<string>`ts_headline('english', ${docChunks.body}, ${tsquery}, ${HEADLINE_OPTIONS})`,
  })
    .from(docChunks)
    .innerJoin(docPages, eq(docPages.id, docChunks.pageId))
    .innerJoin(docSources, eq(docSources.id, docChunks.sourceId))
    .where(and(sql`${VECTOR} @@ ${tsquery}`, eq(docSources.enabled, true), forProduct))
    .orderBy(sql`ts_rank_cd(${VECTOR}, ${tsquery}) DESC`, docChunks.id)
    .limit(limit)
  return rows
}
