// Playbooks → Documentation Sources (v1.509.0), against pglite with a fake
// GitHub behind safeFetch: who gets in, what a copy stores, what a later copy
// skips, and what the search returns. No AI call anywhere.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { DocSearchHit, DocSource } from '../../../shared/docSources.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

// The fake GitHub. `files` is the repository; a path in `broken` fails to download.
const gh = {
  exists: true,
  files: new Map<string, string>(),
  broken: new Set<string>(),
  calls: [] as { url: string; auth: string | null }[],
}
const sha = (text: string) => createHash('sha1').update(text).digest('hex')
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function tree(dir: string, recursive: boolean) {
  const prefix = dir ? `${dir}/` : ''
  const entries = new Map<string, { path: string; type: string; sha: string; size?: number }>()
  for (const [path, text] of gh.files) {
    if (!path.startsWith(prefix)) continue
    const rest = path.slice(prefix.length)
    if (recursive || !rest.includes('/')) { entries.set(rest, { path: rest, type: 'blob', sha: sha(text), size: text.length }); continue }
    const folder = rest.split('/')[0]!
    entries.set(folder, { path: folder, type: 'tree', sha: `dir:${prefix}${folder}` })
  }
  return { tree: [...entries.values()], truncated: false }
}

function fakeGitHub(rawUrl: string | URL, init?: RequestInit): Response {
  const url = new URL(String(rawUrl))
  const headers = (init?.headers ?? {}) as Record<string, string>
  gh.calls.push({ url: url.href, auth: headers['Authorization'] ?? null })
  if (url.hostname === 'raw.githubusercontent.com') {
    const path = decodeURIComponent(url.pathname.split('/').slice(4).join('/'))
    const text = gh.files.get(path)
    return text === undefined || gh.broken.has(path) ? new Response('nope', { status: 500 }) : new Response(text)
  }
  if (!gh.exists) return json({ message: 'Not Found' }, 404)
  const path = url.pathname.replace('/repos/acme/product-docs', '')
  if (path === '') return json({ default_branch: 'main' })
  if (path.startsWith('/branches/')) return json({ commit: { sha: 'commit1', commit: { tree: { sha: 'root' } } } })
  if (path.startsWith('/git/trees/')) {
    const id = decodeURIComponent(path.slice('/git/trees/'.length))
    return json(tree(id === 'root' ? '' : id.slice('dir:'.length), url.searchParams.get('recursive') === '1'))
  }
  return json({ message: 'Not Found' }, 404)
}

vi.mock('../../services/net/safeFetch.js', () => ({
  safeFetch: async (url: string | URL, init?: RequestInit) => fakeGitHub(url, init),
}))

let schema: typeof import('../../../../drizzle/schema.js')
let sync: typeof import('../../services/docSources/sync.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { appAdmin: '', rep: '', vault: '', shield: '' }

async function call<T = unknown>(method: string, path: string, body?: unknown, who = ids.appAdmin) {
  actingAs = who
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

async function setDemos(enabled: boolean) {
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled })
}

async function settled(id: string): Promise<DocSource> {
  for (let i = 0; i < 200; i += 1) {
    const res = await call<DocSource>('GET', `/doc-sources/${id}`)
    if (res.json.data.lastSyncStatus !== 'running') return res.json.data
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error('the copy never finished')
}

const page = (title: string, body: string) => `# ${title}\n\n${body}\n`
const LONG = ' It is described here in enough words that the section stands on its own and is not folded into its neighbour, which keeps a search result readable when it is shown to someone in the middle of a demo.'

function resetRepo() {
  gh.exists = true
  gh.broken.clear()
  gh.calls.length = 0
  gh.files.clear()
  gh.files.set('README.md', page('Acme Vault', `Acme Vault keeps secrets encrypted with customer managed keys.${LONG}`))
  gh.files.set('docs/sso.md', page('Single sign-on', `Vault supports SAML and OpenID Connect for single sign-on.${LONG}`))
  gh.files.set('docs/release-notes/v2.md', page('Release notes', `Version two adds audit log export.${LONG}`))
  gh.files.set('docs/logo.png', 'not markdown')
}

const body = (over: Record<string, unknown> = {}) => ({ name: 'Vault docs', location: 'https://github.com/acme/product-docs', allProducts: true, ...over })

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  sync = await import('../../services/docSources/sync.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const user = async (name: string, isAppAdmin = false) => {
    const [row] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${name}@example.com`, displayName: name, isAppAdmin }).returning()
    return row!.id
  }
  ids.appAdmin = await user('appadmin', true)
  ids.rep = await user('rep')
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: ids.rep, role: 'contributor' })
  const products = await testDb.insert(schema.products).values([{ name: 'Acme Vault' }, { name: 'Acme Shield' }]).returning()
  ids.vault = products[0]!.id
  ids.shield = products[1]!.id
  const { playbooksRouter } = await import('./index.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/playbooks', playbooksRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await setDemos(true)
})

beforeEach(async () => {
  resetRepo()
  await testDb.delete(schema.docSources)
  await testDb.delete(schema.jobRuns)
})

describe('/api/playbooks/doc-sources', () => {
  it('needs the Playbooks page and Demos turned on', async () => {
    expect((await call('GET', '/doc-sources', undefined, ids.rep)).status).toBe(403)
    expect((await call('POST', '/doc-sources', body(), ids.rep)).status).toBe(403)
    expect((await call('GET', '/doc-sources/search?q=vault', undefined, ids.rep)).status).toBe(403)
    await setDemos(false)
    try {
      expect((await call('GET', '/doc-sources')).status).toBeGreaterThanOrEqual(400)
    } finally {
      await setDemos(true)
    }
  })

  it('refuses a source without a usable repository or product', async () => {
    expect((await call('POST', '/doc-sources', body({ location: 'not a repository' }))).json.error).toBe('errors.demos.doc_source_location')
    expect((await call('POST', '/doc-sources', body({ name: ' ' }))).json.error).toBe('errors.demos.doc_source_invalid')
    expect((await call('POST', '/doc-sources', body({ allProducts: false, productIds: [] }))).json.error).toBe('errors.demos.doc_source_invalid')
    expect((await call('POST', '/doc-sources', body({ syncIntervalHours: 5 }))).json.error).toBe('errors.demos.doc_source_invalid')
  })

  it('copies a new source straight away, keeps the token secret and sends it only to GitHub', async () => {
    const created = await call<DocSource>('POST', '/doc-sources', body({ token: 'ghp_secret_value' }))
    expect(created.status).toBe(201)
    expect(created.json.data.location).toBe('acme/product-docs')
    expect(created.json.data.tokenSet).toBe(true)
    expect(JSON.stringify(created.json)).not.toContain('ghp_secret_value')
    const [row] = await testDb.select().from(schema.docSources).where(eq(schema.docSources.id, created.json.data.id))
    expect(row!.tokenEncrypted).not.toContain('ghp_secret_value')

    const done = await settled(created.json.data.id)
    expect([done.lastSyncStatus, done.pageCount, done.lastRevision]).toEqual(['ok', 3, 'commit1'])
    expect(done.lastSyncStats).toMatchObject({ added: 3, updated: 0, unchanged: 0, removed: 0, failed: 0 })
    expect(gh.calls.length).toBeGreaterThan(0)
    expect(gh.calls.every((c) => c.auth === 'Bearer ghp_secret_value')).toBe(true)

    const pages = await call<{ path: string; title: string; url: string }[]>('GET', `/doc-sources/${done.id}/pages`)
    expect(pages.json.meta['total']).toBe(3)
    expect(pages.json.data.find((p) => p.path === 'docs/sso.md')).toMatchObject({ title: 'Single sign-on', url: 'https://github.com/acme/product-docs/blob/main/docs/sso.md' })

    // A blank token on a later save keeps the saved one; clearToken removes it.
    const kept = await call<DocSource>('PUT', `/doc-sources/${done.id}`, body({ name: 'Vault docs 2' }))
    expect([kept.json.data.name, kept.json.data.tokenSet]).toEqual(['Vault docs 2', true])
    const cleared = await call<DocSource>('PUT', `/doc-sources/${done.id}`, body({ clearToken: true }))
    expect(cleared.json.data.tokenSet).toBe(false)
  })

  it('downloads only what changed on a later copy and drops pages that are gone', async () => {
    const created = await call<DocSource>('POST', '/doc-sources', body({ enabled: false }))
    const id = created.json.data.id
    expect(created.json.data.lastSyncStatus).toBe('never')
    expect((await sync.syncDocSourceNow(id))!.stats).toMatchObject({ added: 3 })

    gh.calls.length = 0
    expect((await sync.syncDocSourceNow(id))!.stats).toMatchObject({ added: 0, updated: 0, unchanged: 3, removed: 0 })
    expect(gh.calls.some((c) => c.url.includes('raw.githubusercontent.com'))).toBe(false)

    gh.files.set('docs/sso.md', page('Single sign-on', `Vault now also supports passkeys.${LONG}`))
    gh.files.delete('README.md')
    gh.files.set('docs/backup.md', page('Backups', `Backups are encrypted and kept for thirty five days.${LONG}`))
    const third = (await sync.syncDocSourceNow(id))!
    expect(third.status).toBe('ok')
    expect(third.stats).toMatchObject({ added: 1, updated: 1, unchanged: 1, removed: 1 })
    const paths = (await testDb.select({ path: schema.docPages.path }).from(schema.docPages)).map((p) => p.path).sort()
    expect(paths).toEqual(['docs/backup.md', 'docs/release-notes/v2.md', 'docs/sso.md'])
    expect((await call<DocSearchHit[]>('GET', '/doc-sources/search?q=passkeys')).json.data).toHaveLength(0) // the source is off
  })

  it('follows the folders, the leave-out list and the page limit', async () => {
    const created = await call<DocSource>('POST', '/doc-sources', body({ enabled: false, includePaths: ['/docs/', 'missing/folder'], excludePatterns: ['release-notes'] }))
    const first = (await sync.syncDocSourceNow(created.json.data.id))!
    expect(first.stats).toMatchObject({ added: 1, skipped: 1, missingFolders: ['missing/folder'], matched: null })
    expect((await testDb.select({ path: schema.docPages.path }).from(schema.docPages)).map((p) => p.path)).toEqual(['docs/sso.md'])

    await call('PUT', `/doc-sources/${created.json.data.id}`, body({ enabled: false, maxPages: 2 }))
    const second = (await sync.syncDocSourceNow(created.json.data.id))!
    expect(second.stats.matched).toBe(3)
    expect(Number((await call<DocSource>('GET', `/doc-sources/${created.json.data.id}`)).json.data.pageCount)).toBe(2)
  })

  it('keeps the earlier copy when a page or the repository can not be read', async () => {
    const created = await call<DocSource>('POST', '/doc-sources', body({ enabled: false }))
    const id = created.json.data.id
    await sync.syncDocSourceNow(id)
    gh.files.set('docs/sso.md', page('Single sign-on', `Changed text.${LONG}`))
    gh.broken.add('docs/sso.md')
    const partial = (await sync.syncDocSourceNow(id))!
    expect([partial.status, partial.stats.failed, partial.stats.errors[0]]).toEqual(['partial', 1, 'docs/sso.md: GitHub returned 500'])

    gh.exists = false
    expect((await sync.syncDocSourceNow(id))!.status).toBe('error')
    const after = (await call<DocSource>('GET', `/doc-sources/${id}`)).json.data
    expect([after.lastSyncStatus, after.lastSyncError, after.pageCount]).toEqual(['error', 'not_found', 3])
  })

  it('searches the copied pages by word, for the product asked about', async () => {
    const everyone = await call<DocSource>('POST', '/doc-sources', body({ enabled: true, syncIntervalHours: 0 }))
    await settled(everyone.json.data.id)
    gh.files.clear()
    gh.files.set('shield.md', page('Acme Shield firewall', `Shield blocks traffic with a managed firewall and single sign-on is required.${LONG}`))
    const scoped = await call<DocSource>('POST', '/doc-sources', body({ name: 'Shield docs', allProducts: false, productIds: [ids.shield] }))
    await settled(scoped.json.data.id)

    const sso = (await call<DocSearchHit[]>('GET', '/doc-sources/search?q=single%20sign-on')).json.data
    expect(sso.map((h) => h.sourceName).sort()).toEqual(['Shield docs', 'Vault docs'])
    expect(sso.find((h) => h.title === 'Single sign-on')!.snippet).toContain('⟦single⟧')

    const forVault = (await call<DocSearchHit[]>('GET', `/doc-sources/search?q=single%20sign-on&productId=${ids.vault}`)).json.data
    expect(forVault.map((h) => h.sourceName)).toEqual(['Vault docs'])
    const forShield = (await call<DocSearchHit[]>('GET', `/doc-sources/search?q=firewall&productId=${ids.shield}`)).json.data
    expect(forShield.map((h) => h.title)).toEqual(['Acme Shield firewall'])

    // No section holds every word, so sections with any of them are offered.
    const loose = (await call<DocSearchHit[]>('GET', '/doc-sources/search?q=firewall%20passkeys%20zebra')).json.data
    expect(loose.map((h) => h.title)).toEqual(['Acme Shield firewall'])
    expect((await call('GET', '/doc-sources/search?q=')).status).toBe(400)

    // A source whose only product was deleted is never widened to every product.
    await testDb.delete(schema.docSourceProducts)
    expect((await call<DocSearchHit[]>('GET', '/doc-sources/search?q=firewall')).json.data).toHaveLength(0)
  })

  it('never copies or changes a sample source, and deletes a source with its pages', async () => {
    const { seedDemoDocSources, removeDemoDocSources } = await import('../../services/demo/docSourceFixtures.js')
    const own = await call<DocSource>('POST', '/doc-sources', body({ enabled: false }))
    const counts = await seedDemoDocSources({ adminUserId: ids.appAdmin, productIdByName: new Map([['Security Add-on', ids.shield]]) })
    expect(counts).toEqual({ sources: 2, pages: 6 })
    const list = (await call<DocSource[]>('GET', '/doc-sources')).json.data
    const sample = list.find((s) => s.isSample && s.allProducts)!
    expect(list.filter((s) => s.isSample)).toHaveLength(2)
    expect((await call('PUT', `/doc-sources/${sample.id}`, body())).json.error).toBe('errors.demos.doc_source_sample')
    expect((await call('POST', `/doc-sources/${sample.id}/sync`)).json.error).toBe('errors.demos.doc_source_sample')
    expect(await sync.syncDocSourceNow(sample.id)).toBeNull()
    expect(await sync.dueDocSources()).toEqual([])
    expect((await call<DocSearchHit[]>('GET', '/doc-sources/search?q=audit%20log')).json.data.length).toBeGreaterThan(0)
    const keys = (productId: string) => call<DocSearchHit[]>('GET', `/doc-sources/search?q=customer-managed%20keys&productId=${productId}`)
    expect((await keys(ids.vault)).json.data.some((h) => h.title === 'Encryption and key management')).toBe(false)
    expect((await keys(ids.shield)).json.data[0]!.title).toBe('Encryption and key management')

    expect((await call('DELETE', `/doc-sources/${sample.id}`)).status).toBe(200)
    await removeDemoDocSources()
    const left = (await call<DocSource[]>('GET', '/doc-sources')).json.data
    expect(left.map((s) => s.id)).toEqual([own.json.data.id])
    expect(await testDb.select().from(schema.docChunks)).toHaveLength(0)
  })

  it('refuses a second copy while one runs, and reads an abandoned one as interrupted', async () => {
    const created = await call<DocSource>('POST', '/doc-sources', body({ enabled: false }))
    const id = created.json.data.id
    await testDb.update(schema.docSources).set({ lastSyncStatus: 'running', lastSyncHeartbeatAt: new Date() }).where(eq(schema.docSources.id, id))
    expect((await call('POST', `/doc-sources/${id}/sync`)).json.error).toBe('errors.demos.doc_source_running')
    expect((await call('DELETE', `/doc-sources/${id}`)).status).toBe(409)

    await testDb.update(schema.docSources).set({ lastSyncHeartbeatAt: new Date(Date.now() - sync.DOC_SYNC_STALE_MS - 1000) }).where(eq(schema.docSources.id, id))
    const stale = (await call<DocSource>('GET', `/doc-sources/${id}`)).json.data
    expect([stale.lastSyncStatus, stale.lastSyncError]).toEqual(['error', 'interrupted'])
    const again = await call<DocSource>('POST', `/doc-sources/${id}/sync`)
    expect(again.status).toBe(202)
    expect((await settled(id)).lastSyncStatus).toBe('ok')
  })
})

describe('doc_source_sync job', () => {
  it('copies only sources that are due and writes a run only when it did work', async () => {
    expect(await sync.runDocSourceSync()).toBeNull()
    const manual = await call<DocSource>('POST', '/doc-sources', body({ name: 'Manual', enabled: true, syncIntervalHours: 0 }))
    await settled(manual.json.data.id)
    const daily = await call<DocSource>('POST', '/doc-sources', body({ name: 'Daily', enabled: true, syncIntervalHours: 24 }))
    await settled(daily.json.data.id)
    expect(await sync.runDocSourceSync()).toBeNull()
    expect(await testDb.select().from(schema.jobRuns)).toHaveLength(0)

    const tomorrow = new Date(Date.now() + 25 * 3_600_000)
    expect(await sync.dueDocSources(tomorrow)).toEqual([daily.json.data.id])
    await setDemos(false)
    try {
      expect(await sync.runDocSourceSync({ now: tomorrow })).toBeNull()
    } finally {
      await setDemos(true)
    }
    expect(await sync.runDocSourceSync({ now: tomorrow })).toEqual({ copied: 1, failed: 0 })
    const runs = await testDb.select().from(schema.jobRuns)
    expect(runs.map((r) => [r.jobKey, r.status])).toEqual([['doc_source_sync', 'ok']])
  })
})
