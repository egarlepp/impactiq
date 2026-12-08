#!/usr/bin/env node
// v1.559.0: picks and checks release versions so parallel PRs never claim the
// same one. Each release is its own file, src/shared/changelog/<version>.ts
// (see src/shared/changelogFiles.ts and CLAUDE.md §20b). Uses the `gh` CLI for
// GitHub reads (`gh api`), which works in CI (GH_TOKEN) and in local sessions.
//
//   node scripts/changelog-version.mjs next [minor|patch]
//     Prints the next free version: one above the newest on main and in every
//     open PR. Default: minor.
//
//   node scripts/changelog-version.mjs check
//     CI, on a pull request (PR_NUMBER, PR_AUTHOR): the PR adds exactly one
//     release file, its version is not on main, and no older open PR claims it.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const RELEASE_DIR = 'src/shared/changelog'
const FILE_RX = /^src\/shared\/changelog\/(\d+\.\d+\.\d+)\.ts$/
// Bots whose PRs (dependency bumps) don't carry a release of their own.
const EXEMPT_AUTHORS = new Set(['dependabot[bot]'])

function archiveLast() {
  const src = readFileSync(new URL('../src/shared/changelogFiles.ts', import.meta.url), 'utf8')
  const m = /CHANGELOG_ARCHIVE_LAST\s*=\s*'([\d.]+)'/.exec(src)
  if (!m) throw new Error('CHANGELOG_ARCHIVE_LAST not found in src/shared/changelogFiles.ts')
  return m[1]
}

function compareVersions(a, b) {
  const as = a.split('.').map((p) => parseInt(p, 10) || 0)
  const bs = b.split('.').map((p) => parseInt(p, 10) || 0)
  for (let i = 0; i < Math.max(as.length, bs.length); i++) {
    const d = (as[i] ?? 0) - (bs[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

function repoSlug() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()
  const m = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?$/.exec(url)
  if (!m) throw new Error(`Can't tell the GitHub repository from the origin remote: ${url}`)
  return `${m[1]}/${m[2]}`
}

// `gh api` GET returning parsed JSON, or null on 404.
function ghGet(path) {
  try {
    return JSON.parse(execFileSync('gh', ['api', '-X', 'GET', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  } catch (err) {
    const text = `${err.stderr ?? ''}${err.stdout ?? ''}`
    if (/HTTP 404|"status":\s*"404"/.test(text)) return null
    throw new Error(`gh api ${path} failed: ${text.trim() || err.message}`)
  }
}

// Every page of a list endpoint (gh's --paginate can stop after one page).
function ghList(path) {
  const out = []
  for (let page = 1; page <= 30; page++) {
    const sep = path.includes('?') ? '&' : '?'
    const items = ghGet(`${path}${sep}per_page=100&page=${page}`) ?? []
    out.push(...items)
    if (items.length < 100) break
  }
  return out
}

function mainVersions(repo) {
  const listing = ghGet(`repos/${repo}/contents/${RELEASE_DIR}?ref=main`) ?? []
  return listing.flatMap((f) => {
    const m = FILE_RX.exec(`${RELEASE_DIR}/${f.name}`)
    return m ? [m[1]] : []
  })
}

// Release files a PR adds (or renames into place).
function prVersions(repo, number) {
  return ghList(`repos/${repo}/pulls/${number}/files`).flatMap((f) => {
    if (f.status === 'removed') return []
    const m = FILE_RX.exec(f.filename)
    return m ? [m[1]] : []
  })
}

function openPrs(repo) {
  return ghList(`repos/${repo}/pulls?state=open`).map((p) => ({ number: p.number, title: p.title }))
}

function next(kind) {
  if (kind !== 'minor' && kind !== 'patch') throw new Error('Usage: changelog-version.mjs next [minor|patch]')
  const repo = repoSlug()
  const taken = [archiveLast(), ...mainVersions(repo)]
  for (const pr of openPrs(repo)) taken.push(...prVersions(repo, pr.number))
  const newest = taken.sort(compareVersions).at(-1)
  const [maj, min, pat] = newest.split('.').map(Number)
  console.log(kind === 'minor' ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`)
}

function check() {
  const repo = repoSlug()
  const number = Number(process.env.PR_NUMBER)
  if (!Number.isInteger(number) || number <= 0) throw new Error('PR_NUMBER is not set')
  if (EXEMPT_AUTHORS.has(process.env.PR_AUTHOR ?? '')) {
    console.log(`Skipped: PRs by ${process.env.PR_AUTHOR} carry no release file.`)
    return
  }
  const mine = prVersions(repo, number)
  const problems = []
  if (mine.length === 0) {
    problems.push(`Add one release file, ${RELEASE_DIR}/<version>.ts. Pick the version with: npm run changelog:next`)
  } else if (mine.length > 1) {
    problems.push(`Add exactly one release file; this PR adds ${mine.length}: ${mine.join(', ')}`)
  }
  const onMain = new Set(mainVersions(repo))
  const last = archiveLast()
  for (const v of mine) {
    if (compareVersions(v, last) <= 0) problems.push(`${v} is not newer than ${last}, the last release in the archive`)
    if (onMain.has(v)) problems.push(`${v} is already released on main. Rename the file to: npm run changelog:next`)
    // The older PR keeps a version both claim, so only one of them has to move.
    for (const pr of openPrs(repo)) {
      if (pr.number >= number) continue
      if (prVersions(repo, pr.number).includes(v)) {
        problems.push(`${v} is already claimed by open PR #${pr.number} (${pr.title}). Rename the file to: npm run changelog:next`)
      }
    }
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(`::error::${p}`)
    process.exit(1)
  }
  console.log(`Release ${mine[0]} is free.`)
}

const [cmd, arg] = process.argv.slice(2)
try {
  if (cmd === 'next') next(arg ?? 'minor')
  else if (cmd === 'check') check()
  else throw new Error('Usage: changelog-version.mjs next [minor|patch] | check')
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
}
