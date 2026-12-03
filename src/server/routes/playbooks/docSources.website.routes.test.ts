// Playbooks → Documentation Sources, the Website kind (v1.522.0), against
// pglite with a fake site behind safeFetch: llms-full.txt, llms.txt and its
// linked pages, redirects, sites without Markdown, and what is never followed.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'
import type { DocSearchHit, DocSource } from '../../../shared/docSources.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

interface FakePage { body: string; type?: string; status?: number; location?: string }
// The fake site: full address → what it answers. Anything else is a 404.
const site = { pages: new Map<string, FakePage>(), calls: [] as string[], headers: [] as Record<string, string>[] }

vi.mock('../../services/net/safeFetch.js', () => ({
  safeFetch: async (rawUrl: string | URL, init?: RequestInit) => {
    const url = String(rawUrl)
    site.calls.push(url)
    site.headers.push((init?.headers ?? {}) as Record<string, string>)
    const page = site.pages.get(url)
    if (!page) return new Response('<!doctype html><html><body>Not found</body></html>', { status: 404, headers: { 'Content-Type': 'text/html' } })
    if (page.location) return new Response(null, { status: page.status ?? 302, headers: { Location: page.location } })
    return new Response(page.body, { status: page.status ?? 200, headers: { 'Content-Type': page.type ?? 'text/markdown; charset=utf-8' } })
  },
}))

let schema: typeof import('../../../../drizzle/schema.js')
let sync: typeof import('../../services/docSources/sync.js')
let testDb: TestDb
let base = ''
const ids = { appAdmin: '' }

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api/playbooks${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

const LONG = ' It is described here in enough words that the section stands on its own and is not folded into its neighbour, which keeps a search result readable when it is shown to someone in the middle of a demo.'
const HTML = '<!doctype html><html><head><title>Docs</title></head><body><div id="app"></div></body></html>'
const SITE = 'https://docs.acme.example'
const body = (over: Record<string, unknown> = {}) => ({ kind: 'website', name: 'Vault site', location: SITE, allProducts: true, enabled: false, ...over })

async function add(over: Record<string, unknown> = {}): Promise<string> {
  const created = await call<DocSource>('POST', '/doc-sources', body(over))
  expect(created.status).toBe(201)
  return created.json.data.id
}
const copy = async (id: string) => (await sync.syncDocSourceNow(id))!
const pagesOf = async (id: string) => (await call<{ path: string; title: string; url: string }[]>('GET', `/doc-sources/${id}/pages`)).json.data
const source = async (id: string) => (await call<DocSource>('GET', `/doc-sources/${id}`)).json.data

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  sync = await import('../../services/docSources/sync.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [row] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: 'appadmin@example.com', displayName: 'appadmin', isAppAdmin: true }).returning()
  ids.appAdmin = row!.id
  const { playbooksRouter } = await import('./index.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: ids.appAdmin, email: 'someone@example.com' }; next() })
  app.use('/api/playbooks', playbooksRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { setDemosSettings } = await import('../../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
})

beforeEach(async () => {
  site.pages.clear()
  site.calls.length = 0
  site.headers.length = 0
  await testDb.delete(schema.docSources)
})

describe('a Website documentation source', () => {
  it('accepts only a public https address and keeps no token, branch or folders', async () => {
    for (const bad of ['http://docs.acme.example', 'https://user:pw@docs.acme.example', 'https://docs.acme.example:8443', 'https://10.0.0.5/docs', 'https://localhost', 'acme/product-docs extra']) {
      expect([bad, (await call('POST', '/doc-sources', body({ location: bad }))).json.error]).toEqual([bad, 'errors.demos.doc_source_website'])
    }
    const created = await call<DocSource>('POST', '/doc-sources', body({ location: ' docs.acme.example/guide/?x=1#top ', token: 'secret-token-value', branch: 'main', includePaths: ['docs'] }))
    expect(created.json.data).toMatchObject({ kind: 'website', location: `${SITE}/guide`, tokenSet: false, branch: '', includePaths: [] })
    const [row] = await testDb.select().from(schema.docSources)
    expect(row!.tokenEncrypted).toBeNull()

    // The kind is set once: an edit that names another kind stays a website.
    const edited = await call<DocSource>('PUT', `/doc-sources/${created.json.data.id}`, body({ kind: 'github', location: 'acme/product-docs' }))
    expect(edited.json.error).toBe('errors.demos.doc_source_website')
    const renamed = await call<DocSource>('PUT', `/doc-sources/${created.json.data.id}`, body({ kind: 'github', name: 'Renamed' }))
    expect([renamed.json.data.kind, renamed.json.data.name]).toEqual(['website', 'Renamed'])
  })

  it('copies llms-full.txt in one request, a page per top-level heading', async () => {
    site.pages.set(`${SITE}/llms-full.txt`, { type: 'text/plain', body: [
      '# Single sign-on', `Source: ${SITE}/guides/sso`, '', `Vault supports SAML and OpenID Connect.${LONG}`, '', '## Setup', `Create the connection first.${LONG}`,
      '```', '# not a heading, a comment in code', '```',
      '# Audit log', 'Source: https://elsewhere.example/audit', '', `Every change is written to the audit log.${LONG}`,
      '# Audit log', '', `A second page with the same title.${LONG}`,
    ].join('\n') })
    const id = await add()
    const done = await copy(id)
    expect([done.status, done.stats.added]).toEqual(['ok', 3])
    expect(site.calls).toEqual([`${SITE}/llms-full.txt`])
    expect(site.headers[0]!['Authorization']).toBeUndefined()

    const pages = await pagesOf(id)
    expect(pages.find((p) => p.title === 'Single sign-on')).toMatchObject({ path: '/guides/sso', url: `${SITE}/guides/sso` })
    // A "Source:" on another site is never turned into a link.
    expect(pages.filter((p) => p.title === 'Audit log').map((p) => [p.path, p.url]).sort()).toEqual([
      ['llms-full/audit-log', `${SITE}/llms-full.txt`], ['llms-full/audit-log~2', `${SITE}/llms-full.txt`],
    ])
    // Searches read only sources that are on.
    await call('PUT', `/doc-sources/${id}`, body({ enabled: true }))
    const hits = await call<DocSearchHit[]>('GET', '/doc-sources/search?q=comment+in+code')
    expect(hits.json.data[0]).toMatchObject({ title: 'Single sign-on', url: `${SITE}/guides/sso` })

    // A later copy writes nothing that did not change, and drops a page that is gone.
    const again = await copy(id)
    expect(again.stats).toMatchObject({ added: 0, updated: 0, unchanged: 3, removed: 0 })
    site.pages.set(`${SITE}/llms-full.txt`, { type: 'text/plain', body: `# Single sign-on\nSource: ${SITE}/guides/sso\n\nVault now supports passkeys too.${LONG}\n` })
    expect((await copy(id)).stats).toMatchObject({ added: 0, updated: 1, unchanged: 0, removed: 2 })
  })

  it('falls back to llms.txt and copies the pages it links to on the same site', async () => {
    // The site answers unknown addresses with its home page: that is not an llms-full.txt.
    site.pages.set(`${SITE}/llms-full.txt`, { type: 'text/html', body: HTML })
    site.pages.set(`${SITE}/llms.txt`, { type: 'text/plain', body: [
      '# Acme Vault', '> Secrets, encrypted.', '## Docs',
      '- [Single sign-on](/guides/sso.md): SAML and OIDC', `- [Audit log](${SITE}/guides/audit)`, '- [Keys](guides/keys/ "Customer keys")',
      '- [Blog](https://blog.elsewhere.example/post.md)', '- [Insecure](http://docs.acme.example/old.md)', '- [Logo](/logo.png)', '- [Again](/guides/sso.md#setup)',
      '- [Changelog](/changelog.md)', '- [Web only](/guides/web-only)', '- [Broken](/guides/broken.md)',
    ].join('\n') })
    site.pages.set(`${SITE}/guides/sso.md`, { body: `# Single sign-on\n\nVault supports SAML.${LONG}\n` })
    site.pages.set(`${SITE}/guides/audit`, { type: 'text/html', body: HTML })
    site.pages.set(`${SITE}/guides/audit.md`, { body: `Every change is written to the audit log.${LONG}\n` })
    site.pages.set(`${SITE}/guides/keys/`, { type: 'text/html', body: HTML })
    site.pages.set(`${SITE}/guides/keys/index.html.md`, { body: `# Customer keys\n\nBring your own key.${LONG}\n` })
    site.pages.set(`${SITE}/changelog.md`, { body: `# Changelog\n\nVersion two.${LONG}\n` })
    site.pages.set(`${SITE}/guides/web-only`, { type: 'text/html', body: HTML })
    site.pages.set(`${SITE}/guides/broken.md`, { status: 500, body: 'oops' })

    const id = await add({ excludePatterns: ['changelog'] })
    const done = await copy(id)
    expect(done.status).toBe('partial')
    expect(done.stats).toMatchObject({ added: 3, failed: 1, skipped: 1, offSite: 2, notMarkdown: 1, matched: null })
    expect(site.calls.some((c) => c.includes('elsewhere') || c.startsWith('http://') || c.endsWith('.png') || c.includes('changelog'))).toBe(false)
    const pages = await pagesOf(id)
    expect(pages.map((p) => [p.path, p.title]).sort()).toEqual([['/guides/audit', 'Audit log'], ['/guides/keys/', 'Customer keys'], ['/guides/sso.md', 'Single sign-on']])
    expect(pages.find((p) => p.path === '/guides/audit')!.url).toBe(`${SITE}/guides/audit`)

    // A page that fails keeps its earlier copy; one the site stops offering as Markdown goes.
    site.pages.set(`${SITE}/guides/sso.md`, { status: 503, body: 'busy' })
    site.pages.delete(`${SITE}/guides/audit.md`)
    const later = await copy(id)
    expect(later.stats).toMatchObject({ unchanged: 1, removed: 1, failed: 2, notMarkdown: 2 })
    expect((await pagesOf(id)).map((p) => p.path).sort()).toEqual(['/guides/keys/', '/guides/sso.md'])
  })

  it('follows a redirect only within the site, and honours the page limit', async () => {
    site.pages.set(`${SITE}/llms-full.txt`, { body: '', location: 'https://evil.example/llms-full.txt' })
    site.pages.set('https://evil.example/llms-full.txt', { body: `# Stolen\n\nNot ours.${LONG}` })
    site.pages.set(`${SITE}/llms.txt`, { body: '', status: 301, location: 'https://www.docs.acme.example/llms.txt' })
    site.pages.set('https://www.docs.acme.example/llms.txt', { type: 'text/plain', body: '- [One](/one.md)\n- [Two](/two.md)\n- [Three](/three.md)\n' })
    for (const n of ['one', 'two', 'three']) site.pages.set(`https://www.docs.acme.example/${n}.md`, { body: `# Page ${n}\n\nText of ${n}.${LONG}\n` })
    const id = await add({ maxPages: 2 })
    const done = await copy(id)
    expect([done.status, done.stats.added, done.stats.matched]).toEqual(['ok', 2, 3])
    expect(site.calls).not.toContain('https://evil.example/llms-full.txt')
  })

  it('reads one named file, and says why when a site has nothing to copy', async () => {
    site.pages.set(`${SITE}/files/handbook.md`, { body: `# Handbook\n\nHow the product is deployed.${LONG}\n` })
    const file = await add({ location: `${SITE}/files/handbook.md` })
    expect((await copy(file)).stats.added).toBe(1)
    expect(site.calls).toEqual([`${SITE}/files/handbook.md`])

    const none = await add({ name: 'No llms', location: 'https://plain.acme.example' })
    expect((await copy(none)).status).toBe('error')
    expect((await source(none)).lastSyncError).toBe('no_llms_txt')

    site.pages.set('https://locked.acme.example/llms-full.txt', { status: 403, body: 'no' })
    const locked = await add({ name: 'Locked', location: 'https://locked.acme.example' })
    await copy(locked)
    expect((await source(locked)).lastSyncError).toBe('forbidden')

    site.pages.set('https://web.acme.example/llms.txt', { type: 'text/plain', body: Array.from({ length: 40 }, (_, i) => `- [P${i}](/p${i})`).join('\n') })
    for (let i = 0; i < 40; i += 1) site.pages.set(`https://web.acme.example/p${i}`, { type: 'text/html', body: HTML })
    const web = await add({ name: 'Web only', location: 'https://web.acme.example' })
    site.calls.length = 0
    const done = await copy(web)
    expect([done.status, done.stats.notMarkdown, done.stats.added]).toEqual(['ok', 40, 0])
    // After a run of pages with no Markdown the ".md" address is no longer tried.
    expect(site.calls.filter((c) => c.endsWith('.md')).length).toBeLessThan(40)
  })
})
