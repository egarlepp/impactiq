import { Router } from 'express'
import { z } from 'zod'
import { asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { docPages, docSourceProducts, docSources } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { rateLimit } from '../../middleware/rate-limit.js'
import { logAudit } from '../../services/audit/log.js'
import { encryptToken } from '../../services/config/crypto.js'
import { scopeProductIds } from '../../services/demos/productScope.js'
import { searchDocs } from '../../services/docSources/search.js'
import { docSyncState, startDocSync } from '../../services/docSources/sync.js'
import {
  DOC_SEARCH_LIMIT_DEFAULT, DOC_SEARCH_LIMIT_MAX, DOC_SEARCH_QUERY_MAX, DOC_SOURCES_MAX, DOC_SOURCE_KINDS, DOC_SOURCE_LOCATION_MAX, DOC_SOURCE_BRANCH_MAX, DOC_SOURCE_EXCLUDES_MAX,
  DOC_SOURCE_INTERVALS, DOC_SOURCE_INTERVAL_DEFAULT, DOC_SOURCE_NAME_MAX, DOC_SOURCE_PAGES_DEFAULT, DOC_SOURCE_PAGES_MAX,
  DOC_SOURCE_PATHS_MAX, DOC_SOURCE_PATH_MAX, DOC_SOURCE_TOKEN_MAX, EMPTY_DOC_SYNC_STATS, cleanDocPaths, docSourceNextSync,
  isDocSourceKind, normalizeDocLocation, type DocPageSummary, type DocSource, type DocSourceKind, type DocSyncStats,
} from '../../../shared/docSources.js'

// Playbooks → Documentation Sources (docs/demos.md, phase 5). A source is a
// GitHub repository of product documentation, or a website that publishes
// llms.txt / llms-full.txt, copied on a schedule and searched with Postgres
// full-text search; nothing here calls the AI. A source's kind is set when it
// is added and never changed; a website has no branch, folders or token. A source is for
// every product or for the products it names (scopeProductIds). The access
// token is stored encrypted and never sent back: the page only learns whether
// one is saved. Needs the Playbooks page key and is refused while Demos is off.
export const docSourcesRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const pathList = z.array(z.string().max(DOC_SOURCE_PATH_MAX)).max(DOC_SOURCE_PATHS_MAX)
const bodySchema = z.object({
  // Read only when a source is added.
  kind: z.enum(DOC_SOURCE_KINDS).default('github'),
  name: z.string().trim().min(1).max(DOC_SOURCE_NAME_MAX),
  enabled: z.boolean().default(true),
  location: z.string().trim().min(1).max(DOC_SOURCE_LOCATION_MAX),
  branch: z.string().trim().max(DOC_SOURCE_BRANCH_MAX).default(''),
  includePaths: pathList.default([]),
  excludePatterns: z.array(z.string().max(DOC_SOURCE_PATH_MAX)).max(DOC_SOURCE_EXCLUDES_MAX).default([]),
  maxPages: z.number().int().min(1).max(DOC_SOURCE_PAGES_MAX).default(DOC_SOURCE_PAGES_DEFAULT),
  syncIntervalHours: z.number().int().refine((n) => (DOC_SOURCE_INTERVALS as readonly number[]).includes(n)).default(DOC_SOURCE_INTERVAL_DEFAULT),
  allProducts: z.boolean().default(true),
  productIds: z.array(uuid).max(500).default([]),
  // A blank token keeps the saved one; clearToken removes it.
  token: z.string().trim().max(DOC_SOURCE_TOKEN_MAX).default(''),
  clearToken: z.boolean().default(false),
})

const invalid = { data: null, error: 'errors.demos.doc_source_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const running = { data: null, error: 'errors.demos.doc_source_running', meta: {} }

type SourceRow = typeof docSources.$inferSelect

function stats(raw: unknown): DocSyncStats {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<DocSyncStats>
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  return {
    ...EMPTY_DOC_SYNC_STATS,
    added: n(s.added), updated: n(s.updated), unchanged: n(s.unchanged), removed: n(s.removed), failed: n(s.failed), skipped: n(s.skipped),
    missingFolders: list(s.missingFolders),
    matched: typeof s.matched === 'number' ? s.matched : null,
    offSite: n(s.offSite), notMarkdown: n(s.notMarkdown),
    errors: list(s.errors),
  }
}

async function view(rows: SourceRow[]): Promise<DocSource[]> {
  if (rows.length === 0) return []
  const links = await db.select().from(docSourceProducts).where(inArray(docSourceProducts.sourceId, rows.map((r) => r.id)))
  const bySource = new Map<string, string[]>()
  for (const link of links) bySource.set(link.sourceId, [...(bySource.get(link.sourceId) ?? []), link.productId])
  const now = new Date()
  return rows.map((r) => {
    const state = docSyncState(r, now)
    return {
      id: r.id,
      kind: isDocSourceKind(r.kind) ? r.kind : 'github',
      name: r.name,
      enabled: r.enabled,
      allProducts: r.allProducts,
      productIds: r.allProducts ? [] : bySource.get(r.id) ?? [],
      location: r.location,
      branch: r.branch,
      includePaths: r.includePaths,
      excludePatterns: r.excludePatterns,
      maxPages: r.maxPages,
      tokenSet: r.tokenEncrypted !== null,
      syncIntervalHours: r.syncIntervalHours,
      isSample: r.isSample,
      lastSyncStatus: state.status,
      lastSyncError: state.error,
      lastSyncStartedAt: r.lastSyncStartedAt?.toISOString() ?? null,
      lastSyncFinishedAt: r.lastSyncFinishedAt?.toISOString() ?? null,
      lastSyncStats: stats(r.lastSyncStats),
      lastRevision: r.lastRevision,
      pageCount: r.pageCount,
      nextSyncAt: docSourceNextSync({ ...r, lastSyncStatus: state.status }, now)?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
    }
  })
}

async function load(rawId: unknown): Promise<SourceRow | null> {
  const id = uuid.safeParse(rawId)
  if (!id.success) return null
  const [row] = await db.select().from(docSources).where(eq(docSources.id, id.data)).limit(1)
  return row ?? null
}

/** The checked values of a save, or the error response to send. */
async function values(raw: unknown, existingKind: DocSourceKind | null): Promise<
  | { ok: true; body: z.infer<typeof bodySchema>; kind: DocSourceKind; location: string; productIds: string[]; fields: Pick<SourceRow, 'name' | 'enabled' | 'location' | 'branch' | 'includePaths' | 'excludePatterns' | 'maxPages' | 'syncIntervalHours' | 'allProducts'> }
  | { ok: false; status: number; error: string }
> {
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) return { ok: false, status: 400, error: invalid.error }
  const body = parsed.data
  const kind = existingKind ?? body.kind
  const website = kind === 'website'
  const location = normalizeDocLocation(kind, body.location)
  if (!location) return { ok: false, status: 400, error: website ? 'errors.demos.doc_source_website' : 'errors.demos.doc_source_location' }
  // A website is read without a sign-in: no token is kept for one.
  if (website) { body.token = ''; body.clearToken = true }
  const productIds = await scopeProductIds(body.allProducts, body.productIds)
  if (productIds === 'none') return { ok: false, status: 400, error: invalid.error }
  if (productIds === 'missing') return { ok: false, status: 404, error: 'errors.demos.product_not_found' }
  return {
    ok: true, body, kind, location, productIds,
    fields: {
      name: body.name,
      enabled: body.enabled,
      location,
      branch: website ? '' : body.branch,
      includePaths: website ? [] : cleanDocPaths(body.includePaths),
      excludePatterns: [...new Set(body.excludePatterns.map((p) => p.trim()).filter(Boolean))],
      maxPages: body.maxPages,
      syncIntervalHours: body.syncIntervalHours,
      allProducts: body.allProducts,
    },
  }
}

docSourcesRoutes.get('/doc-sources', ...gate, async (_req, res) => {
  const rows = await db.select().from(docSources).orderBy(asc(sql`lower(${docSources.name})`))
  res.json({ data: await view(rows), error: null, meta: {} })
})

// GET /doc-sources/search?q=&productId=&limit=: what a search finds in the
// copied pages, for the page's "Try a search". Registered before /:id.
docSourcesRoutes.get('/doc-sources/search', ...gate, rateLimit({ windowMs: 60_000, max: 60 }), async (req, res) => {
  const parsed = z.object({
    q: z.string().trim().min(1).max(DOC_SEARCH_QUERY_MAX),
    productId: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(DOC_SEARCH_LIMIT_MAX).default(DOC_SEARCH_LIMIT_DEFAULT),
  }).safeParse({
    q: typeof req.query['q'] === 'string' ? req.query['q'] : '',
    productId: typeof req.query['productId'] === 'string' && req.query['productId'] ? req.query['productId'] : undefined,
    limit: typeof req.query['limit'] === 'string' ? req.query['limit'] : undefined,
  })
  if (!parsed.success) { res.status(400).json(invalid); return }
  const hits = await searchDocs(parsed.data.q, { limit: parsed.data.limit, ...(parsed.data.productId ? { productId: parsed.data.productId } : {}) })
  res.json({ data: hits, error: null, meta: {} })
})

docSourcesRoutes.post('/doc-sources', ...gate, async (req, res) => {
  const checked = await values(req.body, null)
  if (!checked.ok) { res.status(checked.status).json({ data: null, error: checked.error, meta: {} }); return }
  const [count] = await db.select({ count: sql<string>`count(*)` }).from(docSources)
  if (Number(count?.count ?? 0) >= DOC_SOURCES_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const { body, kind, productIds, fields } = checked
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx.insert(docSources).values({
      ...fields,
      kind,
      tokenEncrypted: body.token ? encryptToken(body.token) : null,
      updatedBy: req.user!.id,
    }).returning()
    if (productIds.length > 0) await tx.insert(docSourceProducts).values(productIds.map((productId) => ({ sourceId: row!.id, productId })))
    return row!
  })
  await logAudit(req, {
    action: 'doc_source.create',
    targetType: 'doc_source',
    targetId: inserted.id,
    meta: { name: inserted.name, kind: inserted.kind, location: inserted.location, allProducts: inserted.allProducts, products: productIds.length, tokenSet: inserted.tokenEncrypted !== null },
  })
  // A new source is copied straight away, so the admin sees whether the settings work.
  if (inserted.enabled) await startDocSync(inserted.id)
  const [data] = await view([(await load(inserted.id)) ?? inserted])
  res.status(201).json({ data, error: null, meta: {} })
})

docSourcesRoutes.get('/doc-sources/:id', ...gate, async (req, res) => {
  const row = await load(req.params['id'])
  if (!row) { res.status(404).json(notFound); return }
  const [data] = await view([row])
  res.json({ data, error: null, meta: {} })
})

docSourcesRoutes.put('/doc-sources/:id', ...gate, async (req, res) => {
  const existing = await load(req.params['id'])
  if (!existing) { res.status(404).json(notFound); return }
  if (existing.isSample) { res.status(400).json({ data: null, error: 'errors.demos.doc_source_sample', meta: {} }); return }
  const checked = await values(req.body, isDocSourceKind(existing.kind) ? existing.kind : 'github')
  if (!checked.ok) { res.status(checked.status).json({ data: null, error: checked.error, meta: {} }); return }
  const { body, productIds, fields } = checked
  const tokenEncrypted = body.clearToken ? null : body.token ? encryptToken(body.token) : existing.tokenEncrypted
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(docSources)
      .set({ ...fields, tokenEncrypted, updatedBy: req.user!.id, updatedAt: new Date() })
      .where(eq(docSources.id, existing.id))
      .returning()
    if (!row) return null
    await tx.delete(docSourceProducts).where(eq(docSourceProducts.sourceId, row.id))
    if (productIds.length > 0) await tx.insert(docSourceProducts).values(productIds.map((productId) => ({ sourceId: row.id, productId })))
    return row
  })
  if (!updated) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: 'doc_source.update',
    targetType: 'doc_source',
    targetId: updated.id,
    meta: {
      name: updated.name, location: updated.location, enabled: updated.enabled, allProducts: updated.allProducts, products: productIds.length,
      token: body.clearToken ? 'cleared' : body.token ? 'replaced' : 'kept',
    },
  })
  const [data] = await view([updated])
  res.json({ data, error: null, meta: {} })
})

docSourcesRoutes.delete('/doc-sources/:id', ...gate, async (req, res) => {
  const existing = await load(req.params['id'])
  if (!existing) { res.status(404).json(notFound); return }
  if (docSyncState(existing).status === 'running') { res.status(409).json(running); return }
  await db.delete(docSources).where(eq(docSources.id, existing.id))
  await logAudit(req, {
    action: 'doc_source.delete',
    targetType: 'doc_source',
    targetId: existing.id,
    meta: { name: existing.name, location: existing.location, pages: existing.pageCount },
  })
  res.json({ data: { id: existing.id }, error: null, meta: {} })
})

// POST /doc-sources/:id/sync: Sync now. Answers at once; the copy runs in the
// background and the page reads the source again until it is done.
docSourcesRoutes.post('/doc-sources/:id/sync', ...gate, rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
  const existing = await load(req.params['id'])
  if (!existing) { res.status(404).json(notFound); return }
  if (existing.isSample) { res.status(400).json({ data: null, error: 'errors.demos.doc_source_sample', meta: {} }); return }
  if (!(await startDocSync(existing.id))) { res.status(409).json(running); return }
  await logAudit(req, { action: 'doc_source.sync', targetType: 'doc_source', targetId: existing.id, meta: { name: existing.name } })
  const [data] = await view([(await load(existing.id)) ?? existing])
  res.status(202).json({ data, error: null, meta: {} })
})

// GET /doc-sources/:id/pages: the most recently copied pages, so an admin can see what a source picked up.
docSourcesRoutes.get('/doc-sources/:id/pages', ...gate, async (req, res) => {
  const existing = await load(req.params['id'])
  if (!existing) { res.status(404).json(notFound); return }
  const rows = await db.select({ id: docPages.id, path: docPages.path, url: docPages.url, title: docPages.title, fetchedAt: docPages.fetchedAt })
    .from(docPages).where(eq(docPages.sourceId, existing.id))
    .orderBy(desc(docPages.fetchedAt), asc(docPages.path)).limit(100)
  const data: DocPageSummary[] = rows.map((r) => ({ ...r, fetchedAt: r.fetchedAt.toISOString() }))
  res.json({ data, error: null, meta: { total: existing.pageCount } })
})
