import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleSlash, Clock, ExternalLink, FileText, FlaskConical,
  FolderGit2, Globe, KeyRound, LibraryBig, Package, Pencil, Plus, RefreshCw, Save, Search, Trash2, X, XCircle,
} from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { formatDateTimeInTZ } from '../../lib/tz.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { SingleSelect } from '../ui/single-select.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import {
  DOC_SEARCH_QUERY_MAX, DOC_SOURCES_MAX, DOC_SOURCE_BRANCH_MAX, DOC_SOURCE_KINDS, DOC_SOURCE_LOCATION_MAX, DOC_SOURCE_INTERVALS, DOC_SOURCE_INTERVAL_DEFAULT, DOC_SOURCE_NAME_MAX,
  DOC_SOURCE_PAGES_DEFAULT, DOC_SOURCE_PAGES_MAX, DOC_SOURCE_TOKEN_MAX, cleanDocPaths, normalizeDocLocation, parseDocList, splitDocSnippet,
  type DocPageSummary, type DocSearchHit, type DocSource, type DocSourceKind, type DocSyncStatus,
} from '../../../shared/docSources.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { PlaybookListCard } from './demoContent/PlaybookCard.js'
import { MUTED_PILL, PILL } from './demoContent/ProductContentShell.js'
import { ProductScopeField, ProductScopePills, WARN_PILL, scopeIsSet } from './demoContent/ProductScopeField.js'
import type { ProductOption } from './demoContent/useProductContent.js'
import { PlaybookIntro } from './demoContent/PlaybookIntro.js'

// Playbooks → Documentation → Documentation Sources (docs/demos.md, phase 5).
// A source is a GitHub repository of product documentation, or a website that
// publishes llms.txt / llms-full.txt. Its markdown pages are copied on a
// schedule and made searchable; nothing on this page calls the
// AI. Each source is for every product or for the products picked here.

const ALL = 'all'
const POLL_MS = 3000
const OK_PILL = `${PILL} border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300`
const ERROR_PILL = `${PILL} border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300`
const INFO_PILL = `${PILL} border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300`

interface SourceForm {
  kind: DocSourceKind
  name: string
  location: string
  branch: string
  includePaths: string
  excludePatterns: string
  maxPages: string
  syncIntervalHours: number
  enabled: boolean
  token: string
  clearToken: boolean
  allProducts: boolean
  productIds: string[]
}

const EMPTY_FORM: SourceForm = {
  kind: 'github', name: '', location: '', branch: '', includePaths: '', excludePatterns: '', maxPages: String(DOC_SOURCE_PAGES_DEFAULT),
  syncIntervalHours: DOC_SOURCE_INTERVAL_DEFAULT, enabled: true, token: '', clearToken: false, allProducts: true, productIds: [],
}

function StatusPill({ source }: { source: DocSource }) {
  const { t } = useTranslation()
  const status: DocSyncStatus = source.lastSyncStatus
  if (source.isSample) return <span className={INFO_PILL} title={t('admin.doc_sources.sample_hint')}><FlaskConical className="h-3 w-3" />{t('admin.doc_sources.sample')}</span>
  if (status === 'running') return <span className={INFO_PILL}><Spinner className="h-3 w-3" />{t('admin.doc_sources.status.running')}</span>
  if (status === 'ok') return <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('admin.doc_sources.status.ok')}</span>
  if (status === 'partial') return <span className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('admin.doc_sources.status.partial')}</span>
  if (status === 'error') return <span className={ERROR_PILL}><XCircle className="h-3 w-3" />{t('admin.doc_sources.status.error')}</span>
  return <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('admin.doc_sources.status.never')}</span>
}

function Snippet({ text }: { text: string }) {
  return (
    <>
      {splitDocSnippet(text).map((part, i) => (part.match
        ? <mark key={i} className="rounded bg-amber-100 px-0.5 text-gray-900 dark:bg-amber-500/30 dark:text-amber-100">{part.text}</mark>
        : <span key={i}>{part.text}</span>))}
    </>
  )
}

export function DocSourcesConfig() {
  const { t } = useTranslation()
  const [products, setProducts] = useState<ProductOption[]>([])
  const [sources, setSources] = useState<DocSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // null = closed, 'new' = adding, otherwise the source being edited.
  const [editing, setEditing] = useState<'new' | DocSource | null>(null)
  const [form, setForm] = useState<SourceForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [pagesFor, setPagesFor] = useState<string | null>(null)
  const [pages, setPages] = useState<{ sourceId: string; rows: DocPageSummary[]; total: number } | null>(null)
  const [query, setQuery] = useState('')
  const [searchProduct, setSearchProduct] = useState(ALL)
  const [hits, setHits] = useState<{ query: string; rows: DocSearchHit[] } | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const searchSeq = useRef(0)

  const reload = useCallback(async () => {
    const res = await api.get<DocSource[]>('/api/playbooks/doc-sources')
    if (res.data) setSources(res.data)
    return res
  }, [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([api.get<ProductOption[]>('/api/playbooks/products'), reload()]).then(([list, rows]) => {
      if (cancelled) return
      if (!list.data || !rows.data) setError(list.error ?? rows.error)
      setProducts([...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)))
      if (!rows.data) setSources([])
    })
    return () => { cancelled = true }
  }, [reload])

  // While a copy runs, read the sources again until it is done.
  const anyRunning = (sources ?? []).some((s) => s.lastSyncStatus === 'running')
  useEffect(() => {
    if (!anyRunning) return
    const timer = window.setInterval(() => { void reload() }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [anyRunning, reload])

  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products])

  function open(item: 'new' | DocSource) {
    setForm(item === 'new' ? EMPTY_FORM : {
      kind: item.kind,
      name: item.name,
      location: item.location,
      branch: item.branch,
      includePaths: item.includePaths.join('\n'),
      excludePatterns: item.excludePatterns.join('\n'),
      maxPages: String(item.maxPages),
      syncIntervalHours: item.syncIntervalHours,
      enabled: item.enabled,
      token: '',
      clearToken: false,
      allProducts: item.allProducts,
      productIds: item.productIds,
    })
    setFormError(null)
    setEditing(item)
  }

  const maxPages = Number(form.maxPages)
  const maxPagesOk = Number.isInteger(maxPages) && maxPages >= 1 && maxPages <= DOC_SOURCE_PAGES_MAX
  const isWebsite = form.kind === 'website'
  const locationOk = normalizeDocLocation(form.kind, form.location) !== null
  const missing = [
    ...(form.name.trim() ? [] : [t('admin.doc_sources.field_name')]),
    ...(form.location.trim() ? [] : [t(isWebsite ? 'admin.doc_sources.field_website' : 'admin.doc_sources.field_location')]),
    ...(scopeIsSet(form) ? [] : [t('admin.demo_rescue.field_products')]),
  ]
  const tokenSaved = editing !== null && editing !== 'new' && editing.tokenSet

  async function save() {
    if (!editing || !sources || missing.length > 0 || !maxPagesOk || !locationOk) return
    setSaving(true)
    setFormError(null)
    const body = {
      kind: form.kind,
      name: form.name.trim(),
      enabled: form.enabled,
      location: form.location.trim(),
      branch: form.branch.trim(),
      includePaths: cleanDocPaths(parseDocList(form.includePaths)),
      excludePatterns: parseDocList(form.excludePatterns),
      maxPages,
      syncIntervalHours: form.syncIntervalHours,
      allProducts: form.allProducts,
      productIds: form.allProducts ? [] : form.productIds,
      token: form.clearToken ? '' : form.token.trim(),
      clearToken: form.clearToken,
    }
    const res = editing === 'new'
      ? await api.post<DocSource>('/api/playbooks/doc-sources', body)
      : await api.put<DocSource>(`/api/playbooks/doc-sources/${editing.id}`, body)
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    const next = editing === 'new' ? [...sources, saved] : sources.map((s) => (s.id === saved.id ? saved : s))
    setSources(next.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())))
    setEditing(null)
  }

  async function remove(item: DocSource) {
    if (!sources || !window.confirm(t('admin.doc_sources.delete_confirm', { name: item.name, count: item.pageCount }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/doc-sources/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setSources(sources.filter((s) => s.id !== item.id))
    if (pagesFor === item.id) setPagesFor(null)
  }

  async function syncNow(item: DocSource) {
    if (!sources) return
    setBusyId(item.id)
    setError(null)
    const res = await api.post<DocSource>(`/api/playbooks/doc-sources/${item.id}/sync`, {})
    setBusyId(null)
    if (!res.data) { setError(res.error); void reload(); return }
    const saved = res.data
    setSources(sources.map((s) => (s.id === saved.id ? saved : s)))
  }

  async function togglePages(item: DocSource) {
    if (pagesFor === item.id) { setPagesFor(null); return }
    setPagesFor(item.id)
    setPages(null)
    const res = await api.get<DocPageSummary[]>(`/api/playbooks/doc-sources/${item.id}/pages`)
    const total = typeof res.meta?.['total'] === 'number' ? res.meta['total'] : item.pageCount
    setPages({ sourceId: item.id, rows: res.data ?? [], total })
  }

  async function runSearch() {
    const q = query.trim()
    if (!q) return
    const seq = ++searchSeq.current
    setSearching(true)
    setSearchError(null)
    const params = new URLSearchParams({ q })
    if (searchProduct !== ALL) params.set('productId', searchProduct)
    const res = await api.get<DocSearchHit[]>(`/api/playbooks/doc-sources/search?${params.toString()}`)
    if (seq !== searchSeq.current) return
    setSearching(false)
    if (!res.data) { setSearchError(res.error ?? 'errors.network'); setHits(null); return }
    setHits({ query: q, rows: res.data })
  }

  const header = (
    <PlaybookIntro>{t('admin.doc_sources.description')}</PlaybookIntro>
  )

  if (!sources) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

  const totalPages = sources.reduce((sum, s) => sum + s.pageCount, 0)

  return (
    <section>
      {header}

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(error, { defaultValue: error })}</span>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className={MUTED_PILL}><LibraryBig className="h-3 w-3" />{t('admin.doc_sources.count', { count: sources.length })}</span>
        <span className={MUTED_PILL}><FileText className="h-3 w-3" />{t('admin.doc_sources.pages', { count: totalPages })}</span>
        <div className="ml-auto">
          <Button size="sm" onClick={() => open('new')} disabled={sources.length >= DOC_SOURCES_MAX}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.doc_sources.add')}
          </Button>
        </div>
      </div>

      {sources.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <LibraryBig className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.doc_sources.empty')}</p>
          <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.doc_sources.empty_hint')}</p>
        </div>
      ) : (
        <PlaybookListCard section="doc_sources" count={sources.length}>
          <ul className="flex flex-col gap-2">
            {sources.map((item) => {
              const stats = item.lastSyncStats
              const isRunning = item.lastSyncStatus === 'running'
              const showPages = pagesFor === item.id
              return (
                <li key={item.id} className="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
                  <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{item.name}</p>
                        <StatusPill source={item} />
                        {!item.enabled && <span className={MUTED_PILL}><CircleSlash className="h-3 w-3" />{t('admin.doc_sources.off')}</span>}
                        {item.tokenSet && item.kind !== 'website' && <span className={MUTED_PILL} title={t('admin.doc_sources.token_saved_hint')}><KeyRound className="h-3 w-3" />{t('admin.doc_sources.token_saved')}</span>}
                      </div>
                      {!item.isSample && (item.kind === 'website' ? (
                        <a
                          href={item.location} target="_blank" rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 break-all text-xs text-indigo-700 hover:underline dark:text-indigo-300"
                        >
                          <Globe className="h-3 w-3 shrink-0" />{item.location.replace('https://', '')}<ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <a
                          href={`https://github.com/${item.location}`} target="_blank" rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline dark:text-indigo-300"
                        >
                          <FolderGit2 className="h-3 w-3" />{item.location}{item.branch ? ` (${item.branch})` : ''}<ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                      {item.includePaths.length > 0 && (
                        <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.doc_sources.folders', { folders: item.includePaths.join(', ') })}</p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <ProductScopePills value={item} productName={productName} />
                        <span className={MUTED_PILL}><FileText className="h-3 w-3" />{t('admin.doc_sources.pages', { count: item.pageCount })}</span>
                      </div>
                      {!item.isSample && (
                        <p className="mt-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                          {item.lastSyncFinishedAt && item.lastSyncStatus === 'error'
                            ? t('admin.doc_sources.last_try', { when: formatDateTimeInTZ(item.lastSyncFinishedAt) })
                            : item.lastSyncFinishedAt && item.lastSyncStatus !== 'running'
                            ? t('admin.doc_sources.last_copy', { when: formatDateTimeInTZ(item.lastSyncFinishedAt), added: stats.added, updated: stats.updated, removed: stats.removed, unchanged: stats.unchanged })
                            : isRunning ? t('admin.doc_sources.copying') : t('admin.doc_sources.never_copied')}
                          {' · '}
                          {item.nextSyncAt
                            ? t('admin.doc_sources.next_copy', { when: formatDateTimeInTZ(item.nextSyncAt) })
                            : item.syncIntervalHours === 0 ? t('admin.doc_sources.manual_only') : t('admin.doc_sources.no_next_copy')}
                        </p>
                      )}
                      {item.lastSyncStatus === 'error' && item.lastSyncError && (
                        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-red-700 dark:text-red-300">
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t(item.kind === 'website' ? [`admin.doc_sources.sync_error_website.${item.lastSyncError}`, `admin.doc_sources.sync_error.${item.lastSyncError}`] : `admin.doc_sources.sync_error.${item.lastSyncError}`)}
                        </p>
                      )}
                      {(stats.failed > 0 || stats.missingFolders.length > 0 || stats.matched !== null || stats.notMarkdown > 0 || stats.offSite > 0) && item.lastSyncStatus !== 'running' && (
                        <ul className="mt-1.5 flex flex-col gap-0.5 text-xs text-amber-800 dark:text-amber-300">
                          {stats.failed > 0 && <li className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.doc_sources.warn_failed', { count: stats.failed })}</li>}
                          {stats.missingFolders.length > 0 && <li className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.doc_sources.warn_missing', { folders: stats.missingFolders.join(', ') })}</li>}
                          {stats.matched !== null && <li className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t(item.kind === 'website' ? 'admin.doc_sources.warn_limit_website' : 'admin.doc_sources.warn_limit', { matched: stats.matched, max: item.maxPages })}</li>}
                          {stats.notMarkdown > 0 && <li className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.doc_sources.warn_not_markdown', { count: stats.notMarkdown })}</li>}
                          {stats.offSite > 0 && <li className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.doc_sources.warn_off_site', { count: stats.offSite })}</li>}
                        </ul>
                      )}
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-1">
                      {busyId === item.id && <Spinner className="h-3.5 w-3.5" />}
                      {!item.isSample && (
                        <Button size="sm" variant="outline" disabled={busyId !== null || isRunning} onClick={() => { void syncNow(item) }}>
                          <RefreshCw className={`mr-1 h-3.5 w-3.5 ${isRunning ? 'animate-spin' : ''}`} />{t('admin.doc_sources.sync_now')}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => { void togglePages(item) }} aria-expanded={showPages}>
                        {showPages ? <ChevronDown className="mr-1 h-3.5 w-3.5" /> : <ChevronRight className="mr-1 h-3.5 w-3.5" />}{t('admin.doc_sources.show_pages')}
                      </Button>
                      {!item.isSample && (
                        <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => open(item)} title={t('common.edit')} aria-label={t('common.edit')}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" disabled={busyId !== null || isRunning} onClick={() => { void remove(item) }} title={t('common.delete')} aria-label={t('common.delete')}>
                        <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                      </Button>
                    </div>
                  </div>
                  {showPages && (
                    <div className="mt-3 border-t border-gray-200 pt-2 dark:border-gray-700">
                      {!pages || pages.sourceId !== item.id ? <div className="flex justify-center p-2"><Spinner className="h-4 w-4" /></div>
                        : pages.rows.length === 0 ? <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.doc_sources.pages_empty')}</p>
                          : (
                            <>
                              <ul className="grid grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-2">
                                {pages.rows.map((p) => (
                                  <li key={p.id} className="min-w-0">
                                    <a href={p.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-xs text-gray-800 hover:underline dark:text-gray-200" title={p.path}>
                                      <FileText className="h-3 w-3 shrink-0 text-gray-400 dark:text-gray-500" />
                                      <span className="truncate">{p.title}</span>
                                    </a>
                                  </li>
                                ))}
                              </ul>
                              {pages.total > pages.rows.length && (
                                <p className="mt-2 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.doc_sources.pages_more', { shown: pages.rows.length, total: pages.total })}</p>
                              )}
                            </>
                          )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </PlaybookListCard>
      )}

      <div className="mt-5 rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
        <CardBar pad="sm" className="mb-2 justify-start gap-2">
          <Search className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.doc_sources.try_title')}</h3>
        </CardBar>
        <p className="mb-2 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.doc_sources.try_hint')}</p>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void runSearch() }}>
          <Input
            className="h-8 min-w-0 flex-1 text-sm sm:max-w-md" value={query} maxLength={DOC_SEARCH_QUERY_MAX}
            onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.doc_sources.try_placeholder')} aria-label={t('admin.doc_sources.try_placeholder')}
          />
          <SingleSelect
            label={t('admin.doc_sources.try_product')}
            labelIcon={Package}
            value={searchProduct}
            onChange={setSearchProduct}
            options={[{ value: ALL, label: t('admin.doc_sources.try_every_product') }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
          />
          <Button type="submit" size="sm" disabled={searching || !query.trim()}>
            {searching ? <Spinner className="mr-1 h-3 w-3" /> : <Search className="mr-1 h-3.5 w-3.5" />}{t('common.search')}
          </Button>
        </form>
        {searchError && <p className="mt-2 flex items-start gap-1.5 text-xs text-red-700 dark:text-red-300"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t(searchError, { defaultValue: searchError })}</p>}
        {hits && (hits.rows.length === 0
          ? <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('admin.doc_sources.try_none', { query: hits.query })}</p>
          : (
            <ul className="mt-3 flex flex-col gap-2">
              {hits.rows.map((hit) => (
                <li key={hit.chunkId} className="rounded-md border border-gray-200 p-2 dark:border-gray-700">
                  <a href={hit.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">
                    {hit.heading && hit.heading !== hit.title ? `${hit.title}: ${hit.heading}` : hit.title}<ExternalLink className="h-3 w-3" />
                  </a>
                  <p className="mt-1 text-xs text-gray-700 dark:text-gray-300"><Snippet text={hit.snippet} /></p>
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400"><LibraryBig className="h-3 w-3" />{hit.sourceName}</p>
                </li>
              ))}
            </ul>
          ))}
      </div>

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.doc_sources.add_title') : t('admin.doc_sources.edit_title')}
        titleIcon={LibraryBig}
        className="max-w-2xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="doc-source-name">{t('admin.doc_sources.field_name')}</FieldLabel>
            <Input id="doc-source-name" value={form.name} maxLength={DOC_SOURCE_NAME_MAX} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('admin.doc_sources.field_name_placeholder')} />
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel htmlFor="doc-source-kind">{t('admin.doc_sources.field_kind')}</FieldLabel>
            <Select
              id="doc-source-kind" value={form.kind} disabled={editing !== 'new'}
              onChange={(e) => setForm({ ...form, kind: e.target.value as DocSourceKind, location: '' })}
            >
              {DOC_SOURCE_KINDS.map((k) => <option key={k} value={k}>{t(`admin.doc_sources.kind.${k}`)}</option>)}
            </Select>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(editing === 'new' ? `admin.doc_sources.kind_hint.${form.kind}` : 'admin.doc_sources.kind_fixed')}</p>
          </div>
          {isWebsite ? (
            <>
              <div className="flex flex-col gap-1">
                <FieldLabel required htmlFor="doc-source-location">{t('admin.doc_sources.field_website')}</FieldLabel>
                <Input id="doc-source-location" value={form.location} maxLength={DOC_SOURCE_LOCATION_MAX} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="https://docs.example.com" />
                <p className={`text-[11px] ${form.location.trim() && !locationOk ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>{t('admin.doc_sources.field_website_hint')}</p>
              </div>
                <div className="flex flex-col gap-1">
                  <FieldLabel optional htmlFor="doc-source-exclude">{t('admin.doc_sources.field_exclude')}</FieldLabel>
                  <Textarea id="doc-source-exclude" rows={3} value={form.excludePatterns} onChange={(e) => setForm({ ...form, excludePatterns: e.target.value })} placeholder={'/release-notes/\nCHANGELOG'} />
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.doc_sources.field_exclude_hint')}</p>
                </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <FieldLabel required htmlFor="doc-source-location">{t('admin.doc_sources.field_location')}</FieldLabel>
                  <Input id="doc-source-location" value={form.location} maxLength={500} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="acme/product-docs" />
                  <p className={`text-[11px] ${form.location.trim() && !locationOk ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>{t('admin.doc_sources.field_location_hint')}</p>
                </div>
                <div className="flex flex-col gap-1">
                  <FieldLabel optional htmlFor="doc-source-branch">{t('admin.doc_sources.field_branch')}</FieldLabel>
                  <Input id="doc-source-branch" value={form.branch} maxLength={DOC_SOURCE_BRANCH_MAX} onChange={(e) => setForm({ ...form, branch: e.target.value })} placeholder="main" />
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.doc_sources.field_branch_hint')}</p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <FieldLabel optional htmlFor="doc-source-include">{t('admin.doc_sources.field_include')}</FieldLabel>
                  <Textarea id="doc-source-include" rows={3} value={form.includePaths} onChange={(e) => setForm({ ...form, includePaths: e.target.value })} placeholder={'docs/guides\ndocs/reference'} />
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.doc_sources.field_include_hint')}</p>
                </div>
                <div className="flex flex-col gap-1">
                  <FieldLabel optional htmlFor="doc-source-exclude">{t('admin.doc_sources.field_exclude')}</FieldLabel>
                  <Textarea id="doc-source-exclude" rows={3} value={form.excludePatterns} onChange={(e) => setForm({ ...form, excludePatterns: e.target.value })} placeholder={'/release-notes/\nCHANGELOG'} />
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.doc_sources.field_exclude_hint')}</p>
                </div>
              </div>
            </>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="doc-source-interval">{t('admin.doc_sources.field_interval')}</FieldLabel>
              <Select id="doc-source-interval" value={String(form.syncIntervalHours)} onChange={(e) => setForm({ ...form, syncIntervalHours: Number(e.target.value) })}>
                {DOC_SOURCE_INTERVALS.map((h) => <option key={h} value={h}>{t(`admin.doc_sources.interval.${h}`)}</option>)}
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="doc-source-max">{t('admin.doc_sources.field_max_pages')}</FieldLabel>
              <Input id="doc-source-max" type="number" min={1} max={DOC_SOURCE_PAGES_MAX} value={form.maxPages} onChange={(e) => setForm({ ...form, maxPages: e.target.value })} />
              <p className={`text-[11px] ${maxPagesOk ? 'text-gray-500 dark:text-gray-400' : 'text-red-600 dark:text-red-400'}`}>{t('admin.doc_sources.field_max_pages_hint', { max: DOC_SOURCE_PAGES_MAX })}</p>
            </div>
          </div>
          {!isWebsite && (
            <div className="flex flex-col gap-1">
              <FieldLabel optional htmlFor="doc-source-token">{t('admin.doc_sources.field_token')}</FieldLabel>
              <Input
                id="doc-source-token" type="password" autoComplete="off" value={form.token} maxLength={DOC_SOURCE_TOKEN_MAX} disabled={form.clearToken}
                onChange={(e) => setForm({ ...form, token: e.target.value })}
                placeholder={tokenSaved ? t('admin.doc_sources.field_token_saved_placeholder') : ''}
              />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.doc_sources.field_token_hint')}</p>
              {tokenSaved && (
                <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                  <input type="checkbox" className="h-4 w-4 rounded border-gray-300 dark:border-gray-600" checked={form.clearToken} onChange={(e) => setForm({ ...form, clearToken: e.target.checked, token: '' })} />
                  {t('admin.doc_sources.field_token_clear')}
                </label>
              )}
            </div>
          )}
          <ProductScopeField name="doc-source-scope" value={form} products={products} onChange={(scope) => setForm({ ...form, ...scope })} />
          <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
            <input type="checkbox" className="h-4 w-4 rounded border-gray-300 dark:border-gray-600" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            {t('admin.doc_sources.field_enabled')}
          </label>

          {formError && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t(formError, { defaultValue: formError })}</span>
            </div>
          )}

          <FormSaveBar missing={missing}>
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)} disabled={saving}>
              <X className="mr-1 h-3.5 w-3.5" />{t('common.cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving || missing.length > 0 || !maxPagesOk || !locationOk}>
              {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {t('common.save')}
            </Button>
          </FormSaveBar>
        </form>
      </Dialog>
    </section>
  )
}
