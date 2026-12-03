import { and, eq, inArray, lt, ne, or, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { docChunks, docPages, docSources } from '../../../../drizzle/schema.js'
import { decryptToken } from '../config/crypto.js'
import { isDemosEnabled } from '../demos/settings.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'
import {
  EMPTY_DOC_SYNC_STATS, docSourceNextSync, type DocSyncError, type DocSyncStats, type DocSyncStatus,
} from '../../../shared/docSources.js'
import { extractMarkdown, type DocSection } from './extract.js'
import { GitHubDocsError, GitHubRepo } from './github.js'
import { WebsiteDocsError, parseLlmsIndex, readWebsiteIndex, readWebsitePage, sha256, splitLlmsFull } from './website.js'

// Copies a documentation source's markdown pages into doc_pages / doc_chunks.
// From GitHub, a file that did not change is recognised by its git blob sha and
// never downloaded again, so a routine copy is a handful of listing calls. From
// a website (llms.txt / llms-full.txt, ./website.ts) a page that did not change
// is recognised by a hash of its text and not written again. No AI call
// anywhere in here.

type SourceRow = typeof docSources.$inferSelect

/** A copy that has not reported for this long is treated as dead (the server stopped mid-run). */
export const DOC_SYNC_STALE_MS = 10 * 60 * 1000
const HEARTBEAT_MS = 60 * 1000
const CONCURRENCY = 8
const MAX_ERRORS_REPORTED = 5
const HEADING_MAX = 500
/** Fewer requests at once to someone's website than to GitHub. */
const WEBSITE_CONCURRENCY = 4
/** Once this many linked pages in a row had no Markdown, the ".md" address is no longer tried for the rest. */
const WEBSITE_VARIANT_GIVE_UP = 25

/** The status to show: a copy left "running" by a server that stopped reads as interrupted. */
export function docSyncState(row: Pick<SourceRow, 'lastSyncStatus' | 'lastSyncError' | 'lastSyncHeartbeatAt'>, now: Date = new Date()): { status: DocSyncStatus; error: DocSyncError | null } {
  const status = row.lastSyncStatus as DocSyncStatus
  if (status === 'running' && (!row.lastSyncHeartbeatAt || now.getTime() - row.lastSyncHeartbeatAt.getTime() > DOC_SYNC_STALE_MS)) {
    return { status: 'error', error: 'interrupted' }
  }
  return { status, error: status === 'error' ? ((row.lastSyncError as DocSyncError | null) ?? 'failed') : null }
}

async function mapLimit<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const item = items[next]!
      next += 1
      await fn(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/**
 * Claims the source for one copy. The conditional update makes this safe across
 * replicas: only one wins, and a run abandoned by a stopped server expires.
 * Sample sources (Demo Data) are never copied.
 */
async function claim(id: string): Promise<SourceRow | null> {
  const now = new Date()
  const [row] = await db.update(docSources)
    .set({ lastSyncStatus: 'running', lastSyncError: null, lastSyncStartedAt: now, lastSyncHeartbeatAt: now })
    .where(and(
      eq(docSources.id, id),
      eq(docSources.isSample, false),
      or(
        ne(docSources.lastSyncStatus, 'running'),
        sql`${docSources.lastSyncHeartbeatAt} IS NULL`,
        lt(docSources.lastSyncHeartbeatAt, new Date(now.getTime() - DOC_SYNC_STALE_MS)),
      ),
    ))
    .returning()
  return row ?? null
}

/** Starts a copy in the background. False when one is already running (or the source can't be copied). */
export async function startDocSync(id: string): Promise<boolean> {
  const source = await claim(id)
  if (!source) return false
  void run(source).catch(() => {})
  return true
}

/** Runs a copy to the end (the scheduled job and tests). Null when it could not be claimed. */
export async function syncDocSourceNow(id: string): Promise<{ status: DocSyncStatus; stats: DocSyncStats } | null> {
  const source = await claim(id)
  return source ? run(source) : null
}

interface StoredDoc {
  path: string
  url: string
  title: string
  revision: string
  bytes: number
  sections: DocSection[]
}

async function savePage(sourceId: string, existingId: string | null, doc: StoredDoc): Promise<void> {
  await db.transaction(async (tx) => {
    const values = { title: doc.title, url: doc.url, revision: doc.revision, bytes: doc.bytes, fetchedAt: new Date() }
    let pageId = existingId
    if (pageId) {
      await tx.update(docPages).set(values).where(eq(docPages.id, pageId))
    } else {
      const [row] = await tx.insert(docPages).values({ sourceId, path: doc.path, ...values })
        .onConflictDoUpdate({ target: [docPages.sourceId, docPages.path], set: values })
        .returning({ id: docPages.id })
      pageId = row!.id
    }
    await tx.delete(docChunks).where(eq(docChunks.pageId, pageId))
    const chunks = doc.sections.length > 0 ? doc.sections : [{ heading: doc.title, text: doc.title }]
    for (let i = 0; i < chunks.length; i += 200) {
      await tx.insert(docChunks).values(chunks.slice(i, i + 200).map((c, j) => ({
        pageId: pageId!,
        sourceId,
        position: i + j,
        heading: c.heading.slice(0, HEADING_MAX),
        body: c.text,
      })))
    }
  })
}

async function finish(id: string, status: 'ok' | 'partial' | 'error', error: DocSyncError | null, stats: DocSyncStats, revision: string | null): Promise<void> {
  await db.update(docSources).set({
    lastSyncStatus: status,
    lastSyncError: error,
    lastSyncFinishedAt: new Date(),
    lastSyncStats: stats,
    lastRevision: revision,
    pageCount: sql`(SELECT count(*)::int FROM doc_pages WHERE doc_pages.source_id = ${id}::uuid)`,
  }).where(eq(docSources.id, id))
}

async function run(source: SourceRow): Promise<{ status: DocSyncStatus; stats: DocSyncStats }> {
  const stats: DocSyncStats = { ...EMPTY_DOC_SYNC_STATS, missingFolders: [], errors: [] }
  const noteError = (where: string, err: unknown) => {
    stats.failed += 1
    if (stats.errors.length < MAX_ERRORS_REPORTED) stats.errors.push(`${where}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 400))
  }
  let revision = source.lastRevision
  let lastBeat = Date.now()
  const beat = async () => {
    if (Date.now() - lastBeat < HEARTBEAT_MS) return
    lastBeat = Date.now()
    await db.update(docSources).set({ lastSyncHeartbeatAt: new Date() }).where(eq(docSources.id, source.id))
  }
  try {
    const existing = new Map((await db.select({ id: docPages.id, path: docPages.path, revision: docPages.revision })
      .from(docPages).where(eq(docPages.sourceId, source.id))).map((p) => [p.path, p]))
    const keep = new Set<string>()
    /** Writes a page unless its text is the copy already held. */
    const store = async (doc: StoredDoc) => {
      keep.add(doc.path)
      const prev = existing.get(doc.path)
      if (prev?.revision === doc.revision) { stats.unchanged += 1; return }
      await savePage(source.id, prev?.id ?? null, doc)
      if (prev) stats.updated += 1
      else stats.added += 1
    }

    if (source.kind === 'website') {
      const index = await readWebsiteIndex(source.location)
      revision = sha256(index.text).slice(0, 40)
      const excluded = (path: string) => source.excludePatterns.some((p) => path.includes(p))
      if (index.mode === 'full') {
        const all = splitLlmsFull(index.text, index.fileUrl, Number.MAX_SAFE_INTEGER).pages
        const wanted = all.filter((p) => !excluded(p.path))
        stats.skipped = all.length - wanted.length
        const limited = wanted.slice(0, source.maxPages)
        if (wanted.length > limited.length) stats.matched = wanted.length
        for (const page of limited) {
          try {
            const doc = extractMarkdown(page.markdown, page.title)
            await store({ path: page.path, url: page.url, title: doc.title, revision: sha256(page.markdown), bytes: Buffer.byteLength(page.markdown), sections: doc.sections })
          } catch (err) {
            keep.add(page.path)
            noteError(page.path, err)
          }
          await beat()
        }
      } else {
        const { links, offSite } = parseLlmsIndex(index.text, index.fileUrl)
        stats.offSite = offSite
        const wanted = links.filter((l) => !excluded(l.path))
        stats.skipped = links.length - wanted.length
        const limited = wanted.slice(0, source.maxPages)
        if (wanted.length > limited.length) stats.matched = wanted.length
        let copied = 0
        let htmlInARow = 0
        await mapLimit(limited, WEBSITE_CONCURRENCY, async (link) => {
          try {
            const page = await readWebsitePage(link.url, copied > 0 || htmlInARow < WEBSITE_VARIANT_GIVE_UP)
            if (page === 'not_markdown') {
              // Left out, and any earlier copy goes: the site no longer offers it as Markdown.
              stats.notMarkdown += 1
              htmlInARow += 1
            } else {
              htmlInARow = 0
              copied += 1
              const doc = extractMarkdown(page.text, link.title)
              await store({ path: link.path, url: link.url, title: doc.title, revision: sha256(page.text), bytes: Buffer.byteLength(page.text), sections: doc.sections })
            }
          } catch (err) {
            // The previous copy of the page is kept rather than lost to a blip.
            keep.add(link.path)
            noteError(link.path, err)
          }
          await beat()
        })
      }
    } else {
      let token: string | null = null
      if (source.tokenEncrypted) {
        try { token = decryptToken(source.tokenEncrypted) } catch { throw new GitHubDocsError('bad_token', 'The saved token could not be read') }
      }
      const [owner, repo] = source.location.split('/') as [string, string]
      const gh = new GitHubRepo(owner, repo, token)
      const ref = await gh.resolve(source.branch)
      revision = ref.commit
      const { files, missing } = await gh.listMarkdown(ref.tree, source.includePaths)
      stats.missingFolders = missing
      const wanted = files.filter((f) => !source.excludePatterns.some((p) => f.path.includes(p)))
      stats.skipped = files.length - wanted.length
      const limited = wanted.slice(0, source.maxPages)
      if (wanted.length > limited.length) stats.matched = wanted.length

      await mapLimit(limited, CONCURRENCY, async (f) => {
        keep.add(f.path)
        const prev = existing.get(f.path)
        if (prev?.revision === f.sha) { stats.unchanged += 1; return }
        try {
          const doc = extractMarkdown(await gh.readFile(ref.commit, f.path), f.path.split('/').pop() ?? f.path)
          await savePage(source.id, prev?.id ?? null, {
            path: f.path, url: gh.webUrl(ref.branch, f.path), title: doc.title, revision: f.sha, bytes: f.size, sections: doc.sections,
          })
          if (prev) stats.updated += 1
          else stats.added += 1
        } catch (err) {
          // The previous copy of the page is kept rather than lost to a blip.
          noteError(f.path, err)
        }
        await beat()
      })
    }

    const gone = [...existing.values()].filter((p) => !keep.has(p.path)).map((p) => p.id)
    for (let i = 0; i < gone.length; i += 500) await db.delete(docPages).where(inArray(docPages.id, gone.slice(i, i + 500)))
    stats.removed = gone.length
    const status = stats.failed > 0 ? 'partial' : 'ok'
    await finish(source.id, status, null, stats, revision)
    return { status, stats }
  } catch (err) {
    const code: DocSyncError = err instanceof GitHubDocsError || err instanceof WebsiteDocsError ? err.code : 'failed'
    if (stats.errors.length < MAX_ERRORS_REPORTED) stats.errors.push((err instanceof Error ? err.message : String(err)).slice(0, 400))
    await finish(source.id, 'error', code, stats, revision).catch(() => {})
    return { status: 'error', stats }
  }
}

/** Sources whose interval has passed since their last copy started. */
export async function dueDocSources(now: Date = new Date()): Promise<string[]> {
  const rows = await db.select().from(docSources).where(and(eq(docSources.enabled, true), eq(docSources.isSample, false)))
  return rows.filter((r) => {
    const next = docSourceNextSync({ ...r, lastSyncStatus: docSyncState(r, now).status }, now)
    return next !== null && next.getTime() <= now.getTime()
  }).map((r) => r.id)
}

export interface DocSourceSyncJobResult {
  copied: number
  failed: number
}

// The scheduled job: copies each due source, one at a time. A tick with Demos
// off or nothing due writes no run row.
export async function runDocSourceSync(opts: { now?: Date } = {}): Promise<DocSourceSyncJobResult | null> {
  if (!(await isDemosEnabled())) return null
  const ids = await dueDocSources(opts.now)
  if (ids.length === 0) return null
  const startedAt = new Date()
  const result: DocSourceSyncJobResult = { copied: 0, failed: 0 }
  for (const id of ids) {
    const done = await syncDocSourceNow(id)
    if (!done) continue
    if (done.status === 'error') result.failed += 1
    else result.copied += 1
  }
  if (result.copied + result.failed === 0) return null
  await writeRun(
    'doc_source_sync', startedAt, result.failed > 0 ? 'error' : 'ok',
    `${result.copied} documentation source(s) copied${result.failed > 0 ? `, ${result.failed} failed` : ''}`, result,
  )
  return result
}

let stopFn: (() => void) | null = null
export function startDocSourceSyncWorker(): void {
  if (stopFn) return
  stopFn = scheduleJob('doc_source_sync', 15 * 60 * 1000, async () => {
    await runDocSourceSync().catch(() => {})
  }, { firstRunDelayMs: 5 * 60 * 1000 })
}
