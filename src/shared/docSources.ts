// Playbooks → Documentation Sources (docs/demos.md, phase 5). An admin points
// ImpactIQ at a GitHub repository of product documentation, or at a website
// that publishes llms.txt / llms-full.txt; its markdown pages are copied on a
// schedule, cut into sections and made searchable. No AI is involved: the copy
// and the search are plain Postgres full-text search.

/** Where a source's pages come from. Set when the source is added and never changed. */
export const DOC_SOURCE_KINDS = ['github', 'website'] as const
export type DocSourceKind = (typeof DOC_SOURCE_KINDS)[number]

export function isDocSourceKind(v: unknown): v is DocSourceKind {
  return typeof v === 'string' && (DOC_SOURCE_KINDS as readonly string[]).includes(v)
}
export const DOC_SOURCE_LOCATION_MAX = 500

export const DOC_SOURCE_NAME_MAX = 200
export const DOC_SOURCES_MAX = 50
export const DOC_SOURCE_PATHS_MAX = 100
export const DOC_SOURCE_PATH_MAX = 300
export const DOC_SOURCE_EXCLUDES_MAX = 50
export const DOC_SOURCE_BRANCH_MAX = 200
export const DOC_SOURCE_TOKEN_MAX = 500
export const DOC_SOURCE_PAGES_DEFAULT = 2000
export const DOC_SOURCE_PAGES_MAX = 20000
export const DOC_SOURCE_INTERVAL_DEFAULT = 24
/** Hours between copies. 0 = only when someone clicks Sync now. */
export const DOC_SOURCE_INTERVALS = [0, 6, 12, 24, 72, 168] as const
export const DOC_SEARCH_QUERY_MAX = 300
export const DOC_SEARCH_LIMIT_DEFAULT = 8
export const DOC_SEARCH_LIMIT_MAX = 50
/** A search snippet wraps each matched word in these. */
export const DOC_SNIPPET_START = '⟦'
export const DOC_SNIPPET_END = '⟧'

export const DOC_SYNC_STATUSES = ['never', 'running', 'ok', 'partial', 'error'] as const
export type DocSyncStatus = (typeof DOC_SYNC_STATUSES)[number]

/** Why a copy failed, for the page to word (`admin.doc_sources.sync_error.<code>`). */
export const DOC_SYNC_ERRORS = ['not_found', 'bad_token', 'forbidden', 'rate_limited', 'too_many_files', 'unreachable', 'interrupted', 'failed', 'no_llms_txt', 'too_large'] as const
export type DocSyncError = (typeof DOC_SYNC_ERRORS)[number]

export interface DocSyncStats {
  added: number
  updated: number
  unchanged: number
  removed: number
  failed: number
  /** Markdown files left out by an exclude pattern. */
  skipped: number
  /** Folders to copy that the repository does not have. */
  missingFolders: string[]
  /** How many files matched when the page limit cut the copy short, else null. */
  matched: number | null
  /** Website sources: links in llms.txt that point at another site, which are never followed. */
  offSite: number
  /** Website sources: linked pages that have no Markdown version. */
  notMarkdown: number
  /** The first few files that could not be read ("path: reason"). */
  errors: string[]
}

export const EMPTY_DOC_SYNC_STATS: DocSyncStats = { added: 0, updated: 0, unchanged: 0, removed: 0, failed: 0, skipped: 0, missingFolders: [], matched: null, offSite: 0, notMarkdown: 0, errors: [] }

export interface DocSource {
  id: string
  kind: DocSourceKind
  name: string
  enabled: boolean
  allProducts: boolean
  productIds: string[]
  /** "owner/repo" on GitHub, or a website's https address. */
  location: string
  /** Empty = the repository's default branch. */
  branch: string
  includePaths: string[]
  excludePatterns: string[]
  maxPages: number
  /** Whether an access token is saved. The token itself is never sent. */
  tokenSet: boolean
  syncIntervalHours: number
  /** Sample content from Demo Data: searchable, never copied from GitHub. */
  isSample: boolean
  lastSyncStatus: DocSyncStatus
  lastSyncError: DocSyncError | null
  lastSyncStartedAt: string | null
  lastSyncFinishedAt: string | null
  lastSyncStats: DocSyncStats
  lastRevision: string | null
  pageCount: number
  /** When the next scheduled copy is due; null when there is none. */
  nextSyncAt: string | null
  updatedAt: string
}

export interface DocPageSummary {
  id: string
  path: string
  url: string
  title: string
  fetchedAt: string
}

export interface DocSearchHit {
  chunkId: string
  sourceId: string
  sourceName: string
  title: string
  heading: string
  url: string
  /** The matching passage, matched words wrapped in DOC_SNIPPET_START / DOC_SNIPPET_END. */
  snippet: string
}

const REPO_RX = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/

/** "owner/repo" from what an admin typed (a github.com URL is reduced to it), or null. */
export function normalizeRepoLocation(raw: string): string | null {
  let v = raw.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '')
  if (v.toLowerCase().endsWith('.git')) v = v.slice(0, -4)
  const parts = v.split('/').filter(Boolean)
  // A pasted URL may carry /tree/main/docs after the repository.
  const repo = parts.slice(0, 2).join('/')
  if (parts.length < 2 || !REPO_RX.test(repo) || parts[1] === '.' || parts[1] === '..') return null
  return repo
}

/**
 * A website source's address from what an admin typed, or null: https only, a
 * real host name, no sign-in part, port, query or fragment. It is either the
 * folder that holds llms.txt (the site root or a docs folder) or the address of
 * one .txt / .md file.
 */
export function normalizeWebsiteLocation(raw: string): string | null {
  let v = raw.trim()
  if (!v || v.length > DOC_SOURCE_LOCATION_MAX) return null
  if (!v.includes('://')) v = `https://${v}`
  let url: URL
  try { url = new URL(v) } catch { return null }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  // A name with a dot that is not an IP address.
  if (!host.includes('.') || host.startsWith('[') || host.split('.').every((part) => part !== '' && [...part].every((c) => c >= '0' && c <= '9'))) return null
  const path = url.pathname.split('/').filter(Boolean).join('/')
  return `https://${host}${path ? `/${path}` : ''}`
}

/** True when a website source's address names one file instead of a folder. */
export function websiteLocationIsFile(location: string): boolean {
  const last = location.split('/').pop() ?? ''
  const lower = last.toLowerCase()
  return location.split('/').length > 3 && (lower.endsWith('.txt') || lower.endsWith('.md'))
}

/** The location as stored, for a source of this kind, or null when it is not valid. */
export function normalizeDocLocation(kind: DocSourceKind, raw: string): string | null {
  return kind === 'website' ? normalizeWebsiteLocation(raw) : normalizeRepoLocation(raw)
}

/** Folder paths without leading or trailing slashes, blanks and repeats dropped. */
export function cleanDocPaths(raw: readonly string[]): string[] {
  const out: string[] = []
  for (const item of raw) {
    const v = item.trim().split('/').filter(Boolean).join('/')
    if (v && !out.includes(v)) out.push(v)
  }
  return out
}

/** One entry per line or comma, for the form's text areas. */
export function parseDocList(text: string): string[] {
  return text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)
}

/** A snippet as alternating plain and matched parts, for rendering without HTML. */
export function splitDocSnippet(snippet: string): { text: string; match: boolean }[] {
  const out: { text: string; match: boolean }[] = []
  let rest = snippet
  while (rest.length > 0) {
    const start = rest.indexOf(DOC_SNIPPET_START)
    if (start < 0) { out.push({ text: rest, match: false }); break }
    if (start > 0) out.push({ text: rest.slice(0, start), match: false })
    const end = rest.indexOf(DOC_SNIPPET_END, start + 1)
    if (end < 0) { out.push({ text: rest.slice(start + 1), match: false }); break }
    out.push({ text: rest.slice(start + 1, end), match: true })
    rest = rest.slice(end + 1)
  }
  return out
}

/** When a source's next scheduled copy is due, or null (off, manual only, sample, or running). */
export function docSourceNextSync(s: { enabled: boolean; isSample: boolean; syncIntervalHours: number; lastSyncStatus: DocSyncStatus; lastSyncStartedAt: Date | null }, now: Date): Date | null {
  if (!s.enabled || s.isSample || s.syncIntervalHours <= 0 || s.lastSyncStatus === 'running') return null
  if (!s.lastSyncStartedAt) return now
  return new Date(s.lastSyncStartedAt.getTime() + s.syncIntervalHours * 3_600_000)
}
