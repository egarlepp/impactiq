#!/usr/bin/env node
// Emits the endpoint tables for docs/api.md: every `<router>.METHOD('PATH', ...)`
// under src/server/routes/ (subfolders included) and on `app` in
// src/server/index.ts, with its full path and the guard in front of it.
//
// Run: `node scripts/gen-api-routes.mjs --write` to replace the block between
// the AUTOGEN markers in docs/api.md. Without `--write` it prints the tables.
//
// How paths are worked out: every `const x = Router()` is a router, and every
// `parent.use('/prefix', ..., child)` or `parent.use(child)` is a mount, in any
// file. A router's prefix is its parent's prefix plus the mount path, followed
// up to `app`. A router mounted in two places is listed under both. A router
// nothing mounts is listed with its own paths and marked as not mounted.
//
// How the Auth column is worked out: the strongest of the guard on the route's
// own line, the guard on its mount, and a router-wide `router.use(guard)`. A
// route with none of those is read once more for a check made inside the
// handler (a session, an API key, a setup token, a signed webhook), and only
// then listed as public.

import fs from 'node:fs'
import path from 'node:path'

const ROUTES_DIR = 'src/server/routes'
const INDEX_FILE = 'src/server/index.ts'
const DOC_FILE = 'docs/api.md'
const METHODS = 'get|post|put|patch|delete'

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) return walk(full)
    return e.name.endsWith('.ts') && !e.name.endsWith('.d.ts') && !e.name.endsWith('.test.ts') ? [full] : []
  })
}

const files = [INDEX_FILE, ...walk(ROUTES_DIR)].map((file) => ({ file, src: fs.readFileSync(file, 'utf8') }))

// Every router variable, and the file that declares it.
const routers = new Map([['app', INDEX_FILE]])
for (const { file, src } of files) {
  for (const m of src.matchAll(/\bconst\s+(\w+)\s*=\s*(?:express\.)?Router\(/g)) routers.set(m[1], file)
}

// Guards we name in the Auth column, strongest first.
const GUARDS = [
  [/requireAppAdmin|requireDefaultAdmin/, 'app-admin'],
  [/requireGlobalAdmin/, 'admin'],
  [/requireRole\(([^)]*)\)/, (m) => `role: ${m[1].replace(/['"\s]/g, '')}`],
  [/requireDashboardAccess\(([^)]*)\)/, (m) => `dashboard: ${m[1].replace(/['"\s]/g, '')}`],
  [/requirePlaybooks\w*/, 'playbooks'],
  [/requireSetupToken|setupTokenMatches/, 'setup-token'],
  [/verifyApiKey|requireApiKey/, 'api-key'],
  [/requireAuth/, 'session'],
]
// Checks a handler makes for itself, used only when no middleware guards the route.
const BODY_GUARDS = [
  [/setupTokenMatches\(/, 'setup-token'],
  [/verifyApiKey\(/, 'api-key'],
  [/verify\w*(?:Webhook|Signature)\(/, 'signed'],
  // A session the handler insists on (it answers 401 without one); an optional read doesn't count.
  [/verifySession\([\s\S]*\b401\b/, 'session'],
]
function guardIn(text) {
  for (const [re, label] of GUARDS) {
    const m = text.match(re)
    if (m) return typeof label === 'function' ? label(m) : label
  }
  return null
}

// Exported string constants, so `app.use(SOME_PATH, router)` resolves to its path.
const constants = new Map()
const SHARED_DIR = 'src/shared'
const constantSources = [...files, ...walk(SHARED_DIR).map((file) => ({ file, src: fs.readFileSync(file, 'utf8') }))]
for (const { src } of constantSources) {
  for (const m of src.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*['"`]([^'"`\n]*)['"`]/g)) constants.set(m[1], m[2])
}

// File-local helpers that check an API key, a session and so on: a handler
// calling one is guarded the same way.
const helperGuards = new Map()
for (const { file, src } of files) {
  const found = []
  for (const m of src.matchAll(/\bfunction\s+(\w+)\s*\(/g)) {
    const next = src.slice(m.index + 1).search(/\n(?:export\s+)?(?:async\s+)?function\s|\n\w+\.(?:get|post|put|patch|delete|use)\(/)
    const body = src.slice(m.index, next === -1 ? src.length : m.index + 1 + next)
    const label = bodyGuardIn(body, [])
    if (label) found.push([new RegExp(`\\b${m[1]}\\(`), label])
  }
  helperGuards.set(file, found)
}
function bodyGuardIn(text, helpers) {
  for (const [re, label] of [...BODY_GUARDS, ...helpers]) if (re.test(text)) return label
  return null
}

// Mounts (child -> [{ parent, prefix, guard }]) and each router's own blanket guard.
const mounts = new Map()
const blanket = new Map()
// Paths an inline router-wide check lets through (`if (req.path === '/status') next()`).
const blanketExempt = new Map()
for (const { src } of files) {
  // `router.use((req, res, next) => { ...check... })`: a router-wide check written inline.
  for (const m of src.matchAll(/\b(\w+)\.use\(\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{/g)) {
    if (!routers.has(m[1])) continue
    const end = src.indexOf('\n})', m.index)
    const body = src.slice(m.index, end === -1 ? m.index + 600 : end)
    const label = bodyGuardIn(body, [])
    if (!label) continue
    blanket.set(m[1], strongest(blanket.get(m[1]), label))
    const exempt = [...body.matchAll(/req\.path\s*===\s*['"`]([^'"`]+)['"`]/g)].map((x) => x[1])
    blanketExempt.set(m[1], [...(blanketExempt.get(m[1]) ?? []), ...exempt])
  }
}
for (const { src } of files) {
  for (const m of src.matchAll(/\b(\w+)\.use\(([^\n]*)\)/g)) {
    const parent = m[1]
    if (!routers.has(parent)) continue
    const args = m[2]
    const named = args.match(/^\s*([A-Z][A-Z0-9_]*)\s*,/)?.[1]
    const prefix = args.match(/^\s*['"`]([^'"`]*)['"`]/)?.[1] ?? (named ? constants.get(named) ?? '' : '')
    const children = [...args.matchAll(/\b(\w+)\b/g)].map((x) => x[1]).filter((name) => name !== parent && routers.has(name))
    const guard = guardIn(args)
    if (children.length === 0) {
      // `router.use(requireAuth)`: covers every route of that router.
      if (guard && !prefix) blanket.set(parent, strongest(blanket.get(parent), guard))
      continue
    }
    for (const child of children) mounts.set(child, [...(mounts.get(child) ?? []), { parent, prefix, guard }])
  }
}

function rank(label) {
  if (!label) return GUARDS.length
  const i = ['app-admin', 'admin', 'role', 'dashboard', 'playbooks', 'setup-token', 'api-key', 'signed', 'session'].findIndex((k) => label.startsWith(k))
  return i === -1 ? GUARDS.length : i
}
function strongest(a, b) {
  return rank(a) <= rank(b) ? a ?? b : b ?? a
}

// Every place a router ends up: its full prefix and the guard inherited on the way.
function placements(name, seen = new Set(), skipOwn = false) {
  if (name === 'app') return [{ prefix: '', guard: blanket.get('app') ?? null, mounted: true }]
  if (seen.has(name)) return []
  const own = skipOwn ? null : blanket.get(name) ?? null
  const ups = mounts.get(name)
  if (!ups) return [{ prefix: '', guard: own, mounted: false }]
  return ups.flatMap((up) => placements(up.parent, new Set([...seen, name])).map((p) => ({
    prefix: p.prefix + up.prefix,
    guard: strongest(strongest(p.guard, up.guard), own),
    mounted: p.mounted,
  })))
}

const join = (prefix, sub) => ((prefix + (sub === '/' ? '' : sub)).replace(/\/{2,}/g, '/') || '/')

const all = []
const routeRe = new RegExp(`\\b(\\w+)\\.(${METHODS})\\(\\s*['"\`]([^'"\`]+)['"\`]([^\\n]*)`, 'g')
for (const { file, src } of files) {
  const found = [...src.matchAll(routeRe)]
  for (const [i, m] of found.entries()) {
    const [, name, method, sub, rest] = m
    if (!routers.has(name)) continue
    // The handler: from this route to the next one in the file.
    const body = src.slice(m.index, found[i + 1]?.index ?? src.length)
    const exempt = (blanketExempt.get(name) ?? []).includes(sub)
    // The guard on the route's own line, or on the lines of a call split over several.
    const lineGuard = guardIn(rest) ?? guardIn(src.slice(m.index, m.index + 300).split(/=>|async\s*\(/)[0])
    for (const p of placements(name, new Set(), exempt)) {
      const guard = strongest(lineGuard, p.guard) ?? bodyGuardIn(body, helperGuards.get(file) ?? [])
      all.push({
        method: method.toUpperCase(),
        path: join(p.prefix, sub),
        auth: (guard ?? 'public') + (p.mounted ? '' : ' (router not mounted)'),
        file: path.relative('src/server', file).replace(/\\/g, '/'),
      })
    }
  }
}

const byFile = {}
for (const r of all) (byFile[r.file] ??= []).push(r)

const out = []
out.push(`Total endpoints: **${all.length}**. Source: \`node scripts/gen-api-routes.mjs --write\`.`)
out.push('')
for (const file of Object.keys(byFile).sort()) {
  out.push(`## \`${file}\` (${byFile[file].length} endpoints)`)
  out.push('')
  out.push('| Method | Path | Auth |')
  out.push('|--------|------|------|')
  for (const r of byFile[file].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))) {
    out.push(`| ${r.method} | \`${r.path}\` | ${r.auth} |`)
  }
  out.push('')
}

if (process.argv.includes('--write')) {
  // Replace the block between the markers in docs/api.md.
  const BEGIN = '<!-- BEGIN AUTOGEN -->'
  const END = '<!-- END AUTOGEN -->'
  const doc = fs.readFileSync(DOC_FILE, 'utf8')
  const from = doc.indexOf(BEGIN)
  const to = doc.indexOf(END)
  if (from === -1 || to === -1 || to < from) {
    console.error(`${DOC_FILE}: the ${BEGIN} and ${END} markers were not found`)
    process.exit(1)
  }
  fs.writeFileSync(DOC_FILE, `${doc.slice(0, from + BEGIN.length)}\n\n${out.join('\n')}\n${doc.slice(to)}`)
  console.log(`${DOC_FILE}: ${all.length} endpoints in ${Object.keys(byFile).length} files`)
} else {
  console.log(out.join('\n'))
}
