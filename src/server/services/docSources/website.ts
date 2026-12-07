// Reads a website's llms.txt / llms-full.txt (llmstxt.org): the files a site
// publishes so its documentation can be read as Markdown. llms-full.txt is the
// whole documentation in one file; llms.txt is a list of links to Markdown
// pages. Every request goes through safeFetch (public https only). A redirect
// is followed by hand, and only to the same site. Nothing here parses HTML or
// calls the AI: a page with no Markdown version is counted and left out.
import { createHash } from 'node:crypto'
import { safeFetch } from '../net/safeFetch.js'
import { recordDocResponse, recordDocUnreachable } from './callHealth.js'
import { websiteLocationIsFile, type DocSyncError } from '../../../shared/docSources.js'

const USER_AGENT = 'ImpactIQ-DocSync'
const TIMEOUT_MS = 30_000
const MAX_REDIRECTS = 3
/** llms-full.txt files are large by design; past this the copy stops with `too_large`. */
export const WEBSITE_INDEX_MAX_BYTES = 25_000_000
/** One linked page. Larger ones are generated references, not prose. */
export const WEBSITE_PAGE_MAX_BYTES = 1_000_000
export const WEBSITE_LINKS_MAX = 20_000
const PATH_MAX = 300
const TITLE_MAX = 500

/** A failed website read, with the reason the page words for the admin. */
export class WebsiteDocsError extends Error {
  constructor(readonly code: DocSyncError, message: string) {
    super(message)
    this.name = 'WebsiteDocsError'
  }
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

const bareHost = (host: string) => (host.toLowerCase().startsWith('www.') ? host.slice(4).toLowerCase() : host.toLowerCase())

/** Same site: the same host name, with or without a leading "www.". */
export function sameSite(a: string, b: string): boolean {
  return bareHost(a) === bareHost(b)
}

export interface FetchedText {
  status: number
  /** The address that answered, after any same-site redirect. */
  url: string
  contentType: string
  text: string
}

async function readCapped(res: Response, maxBytes: number): Promise<string | null> {
  const declared = Number(res.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {})
    return null
  }
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * GET as text. A redirect is followed only to the same site over https; one to
 * anywhere else reads as 404. Null text means the body was over `maxBytes`.
 */
export async function fetchSiteText(rawUrl: string, maxBytes: number): Promise<Omit<FetchedText, 'text'> & { text: string | null }> {
  let url = rawUrl
  for (let hop = 0; ; hop += 1) {
    let res: Response
    try {
      res = await safeFetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      recordDocResponse(res.status)
    } catch (err) {
      recordDocUnreachable(err)
      throw new WebsiteDocsError('unreachable', err instanceof Error ? err.message : String(err))
    }
    if (res.status >= 300 && res.status < 400) {
      const target = res.headers.get('location')
      await res.body?.cancel().catch(() => {})
      let next: URL | null = null
      try { next = target ? new URL(target, url) : null } catch { next = null }
      if (!next || hop >= MAX_REDIRECTS || next.protocol !== 'https:' || next.port || !sameSite(next.hostname, new URL(url).hostname)) {
        return { status: 404, url, contentType: '', text: '' }
      }
      next.hash = ''
      url = next.toString()
      continue
    }
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return { status: res.status, url, contentType, text: '' }
    }
    let text: string | null
    try {
      text = await readCapped(res, maxBytes)
    } catch (err) {
      throw new WebsiteDocsError('unreachable', err instanceof Error ? err.message : String(err))
    }
    return { status: res.status, url, contentType, text }
  }
}

/** A web page, not Markdown: by its content type or by how it starts. */
export function looksLikeHtml(contentType: string, text: string): boolean {
  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) return true
  const head = text.slice(0, 400).trimStart().toLowerCase()
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<head') || head.startsWith('<?xml')
}

const isTextType = (contentType: string) => contentType === '' || contentType.startsWith('text/') || contentType.includes('markdown') || contentType.includes('octet-stream')

export interface WebsiteIndex {
  /** `full`: the whole documentation in this one file. `index`: a list of links to pages. */
  mode: 'full' | 'index'
  fileUrl: string
  text: string
}

function refuse(status: number, where: string): never {
  if (status === 401 || status === 403) throw new WebsiteDocsError('forbidden', `The site returned ${status} for ${where}`)
  if (status === 429) throw new WebsiteDocsError('rate_limited', `The site returned 429 for ${where}`)
  throw new WebsiteDocsError('failed', `The site returned ${status} for ${where}`)
}

async function tryIndexFile(url: string): Promise<{ text: string; url: string } | null> {
  const got = await fetchSiteText(url, WEBSITE_INDEX_MAX_BYTES)
  if (got.status === 404 || got.status === 410) return null
  if (got.status < 200 || got.status >= 300) refuse(got.status, url)
  if (got.text === null) throw new WebsiteDocsError('too_large', `${url} is larger than ${WEBSITE_INDEX_MAX_BYTES} bytes`)
  // A site that answers every address with its home page has no llms.txt.
  if (!isTextType(got.contentType) || looksLikeHtml(got.contentType, got.text) || !got.text.trim()) return null
  // The address that answered: links in the file are relative to it.
  return { text: got.text, url: got.url }
}

/**
 * Finds what to copy. A folder address is tried for llms-full.txt first (one
 * request for everything), then llms.txt. A file address is read as is: a file
 * named llms.txt is a list of links, any other file is the documentation itself.
 */
export async function readWebsiteIndex(location: string): Promise<WebsiteIndex> {
  if (websiteLocationIsFile(location)) {
    const file = await tryIndexFile(location)
    if (file === null) throw new WebsiteDocsError('no_llms_txt', `No Markdown file at ${location}`)
    const name = (location.split('/').pop() ?? '').toLowerCase()
    return { mode: name === 'llms.txt' ? 'index' : 'full', fileUrl: file.url, text: file.text }
  }
  const full = await tryIndexFile(`${location}/llms-full.txt`)
  if (full !== null) return { mode: 'full', fileUrl: full.url, text: full.text }
  const index = await tryIndexFile(`${location}/llms.txt`)
  if (index !== null) return { mode: 'index', fileUrl: index.url, text: index.text }
  throw new WebsiteDocsError('no_llms_txt', `No llms-full.txt or llms.txt at ${location}`)
}

export interface FullPage {
  path: string
  url: string
  title: string
  /** The page as Markdown, its title as the first heading. */
  markdown: string
}

function slug(text: string): string {
  let out = ''
  for (const ch of text.toLowerCase()) {
    if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) out += ch
    else if (out && !out.endsWith('-')) out += '-'
    if (out.length >= 120) break
  }
  while (out.endsWith('-')) out = out.slice(0, -1)
  return out || 'page'
}

const isFence = (line: string) => line.trimStart().startsWith('```') || line.trimStart().startsWith('~~~')

/** "Source: https://…" or "URL: https://…" under a page's title, as llms-full.txt files often carry. */
function sourceLine(line: string, fileUrl: string): string | null {
  const colon = line.indexOf(':')
  if (colon < 0) return null
  const label = line.slice(0, colon).trim().toLowerCase()
  if (label !== 'source' && label !== 'url') return null
  const value = line.slice(colon + 1).trim()
  if (!value || value.includes(' ')) return null
  try {
    const u = new URL(value)
    // Only a page on the same site becomes a link someone clicks.
    return u.protocol === 'https:' && !u.username && !u.password && sameSite(u.hostname, new URL(fileUrl).hostname) ? u.toString() : null
  } catch {
    return null
  }
}

/** Cuts llms-full.txt into pages at its top-level ("# ") headings, outside code blocks. */
export function splitLlmsFull(text: string, fileUrl: string, maxPages: number): { pages: FullPage[]; total: number } {
  const host = new URL(fileUrl).hostname
  const body = (text.startsWith('﻿') ? text.slice(1) : text).replace(/\r\n/g, '\n')
  const raw: { title: string; lines: string[] }[] = []
  let current: { title: string; lines: string[] } = { title: host, lines: [] }
  let inFence = false
  for (const line of body.split('\n')) {
    if (isFence(line)) inFence = !inFence
    if (!inFence && line.startsWith('# ') && line.slice(2).trim()) {
      if (current.lines.some((l) => l.trim())) raw.push(current)
      current = { title: line.slice(2).trim().slice(0, TITLE_MAX), lines: [] }
    } else {
      current.lines.push(line)
    }
  }
  if (current.lines.some((l) => l.trim())) raw.push(current)

  const used = new Set<string>()
  const pages: FullPage[] = []
  for (const section of raw.slice(0, maxPages)) {
    let url = fileUrl
    let seen = 0
    for (let i = 0; i < section.lines.length && seen < 4; i += 1) {
      const line = section.lines[i]!
      if (!line.trim()) continue
      seen += 1
      const found = sourceLine(line, fileUrl)
      if (found) {
        url = found
        section.lines.splice(i, 1)
        break
      }
    }
    const base = (url === fileUrl ? `llms-full/${slug(section.title)}` : new URL(url).pathname).slice(0, PATH_MAX)
    let path = base
    for (let n = 2; used.has(path); n += 1) path = `${base}~${n}`
    used.add(path)
    pages.push({ path, url, title: section.title, markdown: `# ${section.title}\n\n${section.lines.join('\n')}` })
  }
  return { pages, total: raw.length }
}

export interface IndexLink {
  title: string
  url: string
  path: string
}

const LINK = /\[([^\]\n]{1,300})\]\(\s*<?([^)\s>]{1,2000})>?(?:\s+"[^"\n]{0,300}")?\s*\)/g
const NOT_A_PAGE = /\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|gz|tgz|mp4|webm|mp3|woff2?|css|js|json|xml)$/i

/** The pages llms.txt links to on the same site, in order, each once. Links elsewhere are counted, never followed. */
export function parseLlmsIndex(text: string, fileUrl: string): { links: IndexLink[]; offSite: number } {
  const base = new URL(fileUrl)
  const links = new Map<string, IndexLink>()
  let offSite = 0
  for (const m of text.matchAll(LINK)) {
    let u: URL
    try { u = new URL(m[2]!, base) } catch { continue }
    if (u.protocol === 'mailto:' || u.protocol === 'tel:') continue
    u.hash = ''
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !sameSite(u.hostname, base.hostname)) { offSite += 1; continue }
    if (NOT_A_PAGE.test(u.pathname)) continue
    const url = u.toString()
    if (url === fileUrl || links.has(url)) continue
    if (links.size >= WEBSITE_LINKS_MAX) break
    links.set(url, { title: m[1]!.trim().slice(0, TITLE_MAX), url, path: `${u.pathname}${u.search}`.slice(0, PATH_MAX) })
  }
  return { links: [...links.values()], offSite }
}

const MARKDOWN_PATH = /\.(md|mdx|markdown|txt)$/i

/** Where a page's Markdown version is, when the page itself is HTML (llmstxt.org: the same address plus ".md"). */
export function markdownVariant(url: string): string | null {
  const u = new URL(url)
  if (MARKDOWN_PATH.test(u.pathname)) return null
  u.pathname = u.pathname.endsWith('/') ? `${u.pathname}index.html.md` : `${u.pathname}.md`
  return u.toString()
}

/**
 * One linked page as Markdown. `not_markdown` when the site only has it as a
 * web page; `tryVariant` false skips the second request for the ".md" address.
 */
export async function readWebsitePage(url: string, tryVariant: boolean): Promise<{ text: string } | 'not_markdown'> {
  const variant = tryVariant ? markdownVariant(url) : null
  for (const candidate of variant ? [url, variant] : [url]) {
    const got = await fetchSiteText(candidate, WEBSITE_PAGE_MAX_BYTES)
    if (got.status === 404 || got.status === 410) {
      if (candidate === url) throw new WebsiteDocsError('not_found', `The site returned ${got.status}`)
      continue
    }
    if (got.status < 200 || got.status >= 300) {
      if (candidate === url) refuse(got.status, new URL(candidate).pathname)
      continue
    }
    if (got.text === null) {
      if (candidate === url) throw new WebsiteDocsError('too_large', 'The page is too large')
      continue
    }
    if (isTextType(got.contentType) && !looksLikeHtml(got.contentType, got.text) && got.text.trim()) return { text: got.text }
  }
  return 'not_markdown'
}
