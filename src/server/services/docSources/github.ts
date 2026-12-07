// Lists and downloads markdown files from a GitHub repository. Listing uses the
// REST API (a handful of calls per copy); file contents come from
// raw.githubusercontent.com, which doesn't count against the API rate limit.
// Both hosts are fixed here, never taken from what an admin typed, and every
// request goes through safeFetch (public https only, no redirects followed).
import { safeFetch } from '../net/safeFetch.js'
import { recordDocResponse, recordDocUnreachable } from './callHealth.js'
import type { DocSyncError } from '../../../shared/docSources.js'

const API = 'https://api.github.com'
const RAW = 'https://raw.githubusercontent.com'
const WEB = 'https://github.com'
const USER_AGENT = 'ImpactIQ-DocSync'
const TIMEOUT_MS = 30_000

const MARKDOWN = /\.(md|mdx|markdown)$/i
/** Files over this size are skipped: they are generated references, not prose. */
export const DOC_MAX_FILE_BYTES = 1_000_000

export interface RepoFile {
  path: string
  sha: string
  size: number
}

/** A failed GitHub call, with the reason the page words for the admin. */
export class GitHubDocsError extends Error {
  constructor(readonly code: DocSyncError, message: string) {
    super(message)
    this.name = 'GitHubDocsError'
  }
}

interface TreeEntry {
  path: string
  type: string
  sha: string
  size?: number
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

async function request(url: string, headers: Record<string, string>): Promise<Response> {
  try {
    const res = await safeFetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
    recordDocResponse(res.status)
    return res
  } catch (err) {
    recordDocUnreachable(err)
    throw new GitHubDocsError('unreachable', err instanceof Error ? err.message : String(err))
  }
}

export class GitHubRepo {
  private readonly headers: Record<string, string>

  constructor(readonly owner: string, readonly repo: string, private readonly token: string | null) {
    this.headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': USER_AGENT,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }
  }

  private async api<T>(path: string): Promise<T> {
    const res = await request(`${API}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${path}`, this.headers)
    if (res.ok) return await res.json() as T
    const where = `${this.owner}/${this.repo}${path}`
    if (res.status === 404) throw new GitHubDocsError('not_found', `Not found: ${where}`)
    if (res.status === 401) throw new GitHubDocsError('bad_token', 'GitHub refused the token')
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      throw new GitHubDocsError('rate_limited', 'GitHub rate limit reached')
    }
    if (res.status === 403) throw new GitHubDocsError('forbidden', `GitHub returned 403 for ${where}`)
    throw new GitHubDocsError('failed', `GitHub returned ${res.status} for ${where}`)
  }

  /** The branch to copy (the default branch when none is named), its commit and root tree. */
  async resolve(branch: string): Promise<{ branch: string; commit: string; tree: string }> {
    const name = branch || (await this.api<{ default_branch: string }>('')).default_branch
    const b = await this.api<{ commit: { sha: string; commit: { tree: { sha: string } } } }>(`/branches/${encodeURIComponent(name)}`)
    return { branch: name, commit: b.commit.sha, tree: b.commit.commit.tree.sha }
  }

  private tree(sha: string, recursive: boolean): Promise<{ tree: TreeEntry[]; truncated: boolean }> {
    return this.api(`/git/trees/${encodeURIComponent(sha)}${recursive ? '?recursive=1' : ''}`)
  }

  /** Walks folder by folder to the tree for `path`, so a large repository never hits the recursive-listing limit. */
  private async subtree(rootTree: string, path: string): Promise<string | null> {
    let sha = rootTree
    for (const segment of path.split('/').filter(Boolean)) {
      const { tree } = await this.tree(sha, false)
      const entry = tree.find((e) => e.type === 'tree' && e.path === segment)
      if (!entry) return null
      sha = entry.sha
    }
    return sha
  }

  /** Markdown files under the folders to copy (or the whole repository), with their blob shas. */
  async listMarkdown(rootTree: string, includePaths: readonly string[]): Promise<{ files: RepoFile[]; missing: string[] }> {
    const files = new Map<string, RepoFile>()
    const missing: string[] = []
    for (const prefix of includePaths.length > 0 ? includePaths : ['']) {
      const sha = prefix ? await this.subtree(rootTree, prefix) : rootTree
      if (!sha) { missing.push(prefix); continue }
      const { tree, truncated } = await this.tree(sha, true)
      if (truncated) throw new GitHubDocsError('too_many_files', `${prefix || 'The repository'} has too many files to list at once`)
      for (const e of tree) {
        if (e.type !== 'blob' || !MARKDOWN.test(e.path) || (e.size ?? 0) > DOC_MAX_FILE_BYTES) continue
        const path = prefix ? `${prefix}/${e.path}` : e.path
        files.set(path, { path, sha: e.sha, size: e.size ?? 0 })
      }
    }
    return { files: [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)), missing }
  }

  async readFile(commit: string, path: string): Promise<string> {
    const res = await request(`${RAW}/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/${encodeURIComponent(commit)}/${encodePath(path)}`, {
      'User-Agent': USER_AGENT,
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
    })
    if (!res.ok) throw new GitHubDocsError('failed', `GitHub returned ${res.status}`)
    return res.text()
  }

  /** The page on github.com a search result links to. */
  webUrl(branch: string, path: string): string {
    return `${WEB}/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/blob/${encodePath(branch)}/${encodePath(path)}`
  }
}
