// v1.332.0: App Update check — Phase 1 (read-only: "is there an update, and
// what changed"). Deliberately host-independent — see CLAUDE.md's App
// Updates note. No Dokploy/Docker/CI assumption of any kind: this lists the
// release files in `src/shared/changelog/` on the pinned branch via the plain
// GitHub Contents API. v1.559.0: an update is any release file on the branch
// that this build doesn't carry, not "a higher newest version", so a release
// merged after a higher-numbered one is still noticed. There is deliberately
// no redeploy/restart trigger yet — Phase 2, not built here.
import { db } from '../../db/index.js'
import { systemSettings } from '../../../../drizzle/schema.js'
import { eq } from 'drizzle-orm'
import { encryptToken, decryptToken } from '../config/crypto.js'
import { APP_VERSION, shippedReleaseVersions } from '../../lib/appVersion.js'
import { CHANGELOG_DIR, missingReleaseVersions, newestVersion, versionFromChangelogFile } from '../../../shared/changelogFiles.js'
import { parseChangelogEntrySource, type ParsedChangelogEntry } from './parseChangelog.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'

export const UPDATE_CHECK_JOB_KEY = 'check_for_updates'

const CONFIG_KEY = 'github_update_config'
const STATUS_KEY = 'github_update_status'
// At most this many missing release files are fetched for the notes; the
// update is still reported when there are more.
const MAX_RELEASE_FILES_FETCHED = 25

// The branch this feature reads from is intentionally fixed, not an admin-
// editable field — "pinned" means exactly that. Still surfaced to the admin
// (getUpdateConfigSummary) per the explicit requirement that it be visible,
// not just assumed.
export const PINNED_BRANCH = 'main'

interface GithubUpdateConfig {
  owner: string
  repo: string
  patEncrypted: string
}

export interface UpdateConfigSummary {
  configured: boolean
  owner: string | null
  repo: string | null
  pinnedBranch: string
}

export interface UpdateCheckStatus {
  checkedAt: string | null
  currentVersion: string
  latestVersion: string | null
  updateAvailable: boolean
  newEntries: ParsedChangelogEntry[]
  error: string | null
}

async function readSetting<T>(key: string): Promise<T | null> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1)
  return (row?.value as T | undefined) ?? null
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  const [existing] = await db.select({ key: systemSettings.key }).from(systemSettings).where(eq(systemSettings.key, key)).limit(1)
  if (existing) {
    await db.update(systemSettings).set({ value, updatedAt: new Date() }).where(eq(systemSettings.key, key))
  } else {
    await db.insert(systemSettings).values({ key, value })
  }
}

async function loadConfig(): Promise<GithubUpdateConfig | null> {
  const cfg = await readSetting<GithubUpdateConfig>(CONFIG_KEY)
  if (!cfg?.patEncrypted || !cfg.owner || !cfg.repo) return null
  return cfg
}

// requireDefaultAdmin-gated at the route layer — see rbac.ts and CLAUDE.md.
export async function setUpdateConfig(owner: string, repo: string, pat: string): Promise<void> {
  const value: GithubUpdateConfig = { owner: owner.trim(), repo: repo.trim(), patEncrypted: encryptToken(pat) }
  await writeSetting(CONFIG_KEY, value)
}

export async function clearUpdateConfig(): Promise<void> {
  await db.delete(systemSettings).where(eq(systemSettings.key, CONFIG_KEY))
  await db.delete(systemSettings).where(eq(systemSettings.key, STATUS_KEY))
}

export async function getUpdateConfigSummary(): Promise<UpdateConfigSummary> {
  const cfg = await loadConfig()
  return { configured: !!cfg, owner: cfg?.owner ?? null, repo: cfg?.repo ?? null, pinnedBranch: PINNED_BRANCH }
}

// Cached result of the last check — what every read-only surface (sidebar
// dot, the update modal on open) shows without hitting GitHub itself. Only
// checkForUpdates() (the scheduled job, or an explicit Check Now) refreshes
// this.
export async function getCachedUpdateStatus(): Promise<UpdateCheckStatus | null> {
  return readSetting<UpdateCheckStatus>(STATUS_KEY)
}

// One GitHub Contents API GET on the pinned branch. `raw` asks for the file
// body; otherwise the JSON (a directory listing). 404 comes back as null.
async function githubContentsGet(cfg: GithubUpdateConfig, repoPath: string, raw: boolean): Promise<string | null> {
  const pat = decryptToken(cfg.patEncrypted)
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${repoPath}?ref=${encodeURIComponent(PINNED_BRANCH)}`
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: raw ? 'application/vnd.github.v3.raw' : 'application/vnd.github+json',
        'User-Agent': 'ImpactIQ-App-Update-Check',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: controller.signal,
    })
    if (res.status === 404) return null
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`GitHub returned ${res.status}${res.status === 401 || res.status === 403 ? ' (check the token)' : ''}: ${body.slice(0, 200)}`)
    }
    return await res.text()
  } finally {
    clearTimeout(timeout)
  }
}

// Versions of the release files on the pinned branch. Throws when the
// repository itself can't be read, so a wrong owner/repo is reported; a branch
// with no release folder yet is an empty list.
async function fetchReleaseVersions(cfg: GithubUpdateConfig): Promise<string[]> {
  const repo = await githubContentsGet(cfg, '', false)
  if (repo === null) throw new Error('GitHub returned 404 (check owner/repo/branch)')
  const listing = await githubContentsGet(cfg, CHANGELOG_DIR, false)
  if (listing === null) return []
  const parsed: unknown = JSON.parse(listing)
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return []
    const name = (item as { name?: unknown }).name
    return typeof name === 'string' ? versionFromChangelogFile(name) ?? [] : []
  })
}

// The notes for one release file. A file that can't be read or parsed still
// counts as an update, just without highlights.
async function fetchReleaseEntry(cfg: GithubUpdateConfig, version: string): Promise<ParsedChangelogEntry> {
  try {
    const source = await githubContentsGet(cfg, `${CHANGELOG_DIR}/${version}.ts`, true)
    if (source !== null) {
      const entry = parseChangelogEntrySource(source)
      if (entry.version === version) return entry
    }
  } catch {
    // fall through to an entry with no highlights
  }
  return { version, date: '', highlights: [] }
}

// Runs a live check against GitHub and persists the result. Called by the
// scheduled job on its own cadence, and by the admin's "Check now" button
// (requireAppAdmin — viewing is not the gated action, only configuring/
// clearing the token is).
export async function checkForUpdates(): Promise<UpdateCheckStatus> {
  const checkedAt = new Date().toISOString()
  const cfg = await loadConfig()
  if (!cfg) {
    const status: UpdateCheckStatus = {
      checkedAt,
      currentVersion: APP_VERSION,
      latestVersion: null,
      updateAvailable: false,
      newEntries: [],
      error: 'not_configured',
    }
    await writeSetting(STATUS_KEY, status)
    return status
  }
  try {
    const remote = await fetchReleaseVersions(cfg)
    const missing = missingReleaseVersions(remote, shippedReleaseVersions())
    const newEntries = await Promise.all(missing.slice(0, MAX_RELEASE_FILES_FETCHED).map((v) => fetchReleaseEntry(cfg, v)))
    const status: UpdateCheckStatus = {
      checkedAt,
      currentVersion: APP_VERSION,
      latestVersion: newestVersion(remote),
      updateAvailable: missing.length > 0,
      newEntries,
      error: null,
    }
    await writeSetting(STATUS_KEY, status)
    return status
  } catch (err) {
    const status: UpdateCheckStatus = {
      checkedAt,
      currentVersion: APP_VERSION,
      latestVersion: null,
      updateAvailable: false,
      newEntries: [],
      error: err instanceof Error ? err.message : 'unknown_error',
    }
    await writeSetting(STATUS_KEY, status)
    return status
  }
}

// Background poller — see index.ts. Not configured (the common case until an
// admin sets it up) is a genuine no-op tick and deliberately writes no
// job_runs row, same "only log real work" gate every other fast-tick job in
// this app already follows (CLAUDE.md's Scheduling entry). Once configured,
// every tick is real work (a live GitHub call) and always records a run,
// success or failure, the same as refresh_opp_coverage/refresh_opp_snapshots.
let stopFn: (() => void) | null = null
export function startUpdateCheckWorker(): void {
  if (stopFn) return
  stopFn = scheduleJob(UPDATE_CHECK_JOB_KEY, 6 * 60 * 60 * 1000, async () => {
    const startedAt = new Date()
    const cfg = await loadConfig()
    if (!cfg) return
    const status = await checkForUpdates()
    await writeRun(
      UPDATE_CHECK_JOB_KEY,
      startedAt,
      status.error ? 'error' : 'ok',
      status.error ?? (status.updateAvailable ? `update available: ${status.latestVersion}` : `up to date (${status.currentVersion})`),
      status,
    )
    // v1.335.0: this worker is started unconditionally on every boot
    // (index.ts), so a short firstRunDelayMs — not the full 6h interval —
    // is what makes the cached status self-correct promptly after ANY
    // restart, including the scheduled one restartScheduler.ts triggers.
    // Without this, a real out-of-band deploy (new code staged, container
    // restarted) could sit for up to 6h still showing the old "update
    // available" banner, since the cached github_update_status row was
    // computed by the PREVIOUS process against the OLD APP_VERSION.
  }, { firstRunDelayMs: 10 * 1000 })
}
