import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, Boxes, Clock, LibraryBig, ListChecks, Search, SearchX, X } from 'lucide-react'
import { PageHeader } from '../components/ui/page-header.js'
import { Spinner } from '../components/ui/spinner.js'
import { api } from '../lib/api.js'
import { cn } from '../lib/utils.js'
import { useTeam } from '../hooks/useTeam.js'
import { useCurrentUser } from '../hooks/useCurrentUser.js'
import { useDemosEnabled, useDemosSettled } from '../store/demos.js'
import { DemoSheetSections } from '../components/demos/DemoRunSheet.js'
import { LibraryDocs } from '../components/demos/LibraryDocs.js'
import { CARD, ERROR_BOX, MUTED_PILL, ProductIcon } from '../components/demos/demoUi.js'
import {
  DEMO_LIBRARY_QUERY_MAX, filterLibraryProduct, groupLibraryProducts, libraryItemCount, libraryMinutes, libraryWords, type DemoLibraryProduct,
} from '../../shared/demoLibrary.js'

// The Demo Library (docs/demos.md, phase 3), under Learn: every published
// product of the team with all of its demo content, to read and search without
// planning a demo. Read only; the content is written under Admin → Demo
// Content. The product and the search are in the URL (?product=&q=). The
// search can be carried into the copied documentation (LibraryDocs), on a
// click or Enter.

export default function DemoLibrary() {
  const { t } = useTranslation()
  const enabled = useDemosEnabled()
  const settled = useDemosSettled()
  const { active } = useTeam()
  const { user } = useCurrentUser()
  // The team picked in the sidebar; under All Teams, the person's default team (the same as Plan a Demo).
  const teamId = active && !active.isAll ? active.id : user?.defaultTeamId ?? user?.memberships[0]?.teamId ?? null
  const [params, setParams] = useSearchParams()
  const query = (params.get('q') ?? '').slice(0, DEMO_LIBRARY_QUERY_MAX)
  const productParam = params.get('product')

  const [products, setProducts] = useState<DemoLibraryProduct[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Goes up by one on Enter in the search box, which also searches the documentation.
  const [docsTrigger, setDocsTrigger] = useState(0)
  useEffect(() => {
    if (!enabled || !teamId) return
    let cancelled = false
    setProducts(null)
    setError(null)
    void api.get<DemoLibraryProduct[]>(`/api/demos/library?teamId=${teamId}`).then((res) => {
      if (cancelled) return
      if (res.error || !res.data) setError(res.error ?? 'errors.generic')
      else setProducts(res.data)
    })
    return () => { cancelled = true }
  }, [enabled, teamId])

  const searching = libraryWords(query).length > 0
  // Each product cut down to what the search finds; a product with nothing left drops off the list.
  const found = useMemo(
    () => (products ?? []).flatMap((p) => {
      const cut = filterLibraryProduct(p, query)
      // The same object back means the product itself matched (or there is no search).
      return cut === p || libraryItemCount(cut) > 0 ? [cut] : []
    }),
    [products, query, searching],
  )
  const groups = useMemo(() => groupLibraryProducts(found), [found])
  const selected = found.find((p) => p.id === productParam) ?? groups[0]?.products[0] ?? null
  // The header's totals are the whole product's, whatever the search leaves of it.
  const whole = products?.find((p) => p.id === selected?.id) ?? selected
  // Documentation is offered for the product on screen, or, when the search leaves none, for all of them.
  const anyDocs = (products ?? []).some((p) => p.docs)

  const update = (next: { product?: string; q?: string }) => {
    const copy = new URLSearchParams(params)
    if (next.product !== undefined) copy.set('product', next.product)
    if (next.q !== undefined) { if (next.q) copy.set('q', next.q); else copy.delete('q') }
    setParams(copy, { replace: true })
  }

  if (settled && !enabled) return <Navigate to="/" replace />

  let body: React.ReactNode
  if (!settled) body = <div className="flex justify-center p-10"><Spinner /></div>
  else if (!teamId) body = <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.no_team')}</span></div>
  else if (error) body = <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>
  else if (!products) body = <div className="flex justify-center p-10"><Spinner /></div>
  else if (products.length === 0) body = <div className={cn(CARD, 'flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300')}><Boxes className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" /><span>{t('demos.form.no_products')}</span></div>
  else {
    body = (
      <div className="flex flex-col gap-4 md:h-full md:flex-row">
        <aside className={cn(CARD, 'flex shrink-0 flex-col gap-3 p-3 md:w-72 md:overflow-y-auto')}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="search" value={query} maxLength={DEMO_LIBRARY_QUERY_MAX} onChange={(e) => update({ q: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') setDocsTrigger((n) => n + 1) }}
              placeholder={t('demos.library.search_placeholder')} aria-label={t('demos.library.search_placeholder')}
              className="w-full rounded-md border border-gray-300 bg-white py-1.5 pl-8 pr-8 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:placeholder:text-gray-500 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => update({ q: '' })} title={t('demos.library.search_clear')} aria-label={t('demos.library.search_clear')} className="absolute right-1.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {groups.length === 0 ? (
            <p className="flex items-start gap-2 text-sm text-gray-500 dark:text-gray-400"><SearchX className="mt-0.5 h-4 w-4 shrink-0" />{t('demos.library.no_results')}</p>
          ) : (
            <nav aria-label={t('demos.library.products_label')} className="flex flex-col gap-3">
              {groups.map((g) => (
                <div key={g.family ?? ''}>
                  {(g.family || groups.length > 1) && <p className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{g.family ?? t('demos.library.no_type')}</p>}
                  <ul className="flex flex-col gap-0.5">
                    {g.products.map((p) => {
                      const on = selected?.id === p.id
                      return (
                        <li key={p.id}>
                          <button
                            type="button" onClick={() => update({ product: p.id })} aria-current={on ? 'true' : undefined}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                              on ? 'bg-indigo-50 font-semibold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200' : 'text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700',
                            )}
                          >
                            <ProductIcon product={p} className="h-4 w-4 shrink-0" />
                            <span className="min-w-0 flex-1 break-words">{p.name}</span>
                            {searching && <span className={MUTED_PILL} title={t('demos.library.matches', { count: libraryItemCount(p) })}>{libraryItemCount(p)}</span>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          )}
        </aside>

        <div className="min-w-0 flex-1 md:overflow-y-auto">
          {selected && (
            <div className="flex w-full flex-col gap-4">
              <section className={CARD}>
                <div className="flex flex-wrap items-center gap-2">
                  <ProductIcon product={selected} className="h-5 w-5 shrink-0" />
                  <h2 className="min-w-0 break-words text-lg font-semibold text-gray-900 dark:text-gray-100">{selected.name}</h2>
                  {selected.moduleLabel && <span className={MUTED_PILL}><Boxes className="h-3 w-3" />{selected.moduleLabel}</span>}
                  <span className={MUTED_PILL}><ListChecks className="h-3 w-3" />{t('demos.library.steps_count', { count: (whole ?? selected).steps.length })}</span>
                  <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.minutes', { count: libraryMinutes(whole ?? selected) })}</span>
                </div>
                {selected.tagline && <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{selected.tagline}</p>}
                {searching && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.library.filtered', { count: libraryItemCount(selected), query: query.trim() })}</p>}
              </section>
              <DemoSheetSections
                key={selected.id}
                emptySteps={searching ? null : t('demos.library.no_steps')}
                content={{
                  products: [selected],
                  steps: selected.steps,
                  discovery: selected.discovery,
                  closingQuestions: selected.closingQuestion.trim() ? [{ productId: selected.id, productName: selected.name, question: selected.closingQuestion }] : [],
                  objections: selected.objections,
                  competitors: selected.competitors,
                  rescue: selected.rescue,
                }}
              />
              {searching && teamId && whole?.docs && <LibraryDocs teamId={teamId} productId={selected.id} productName={selected.name} query={query} trigger={docsTrigger} />}
            </div>
          )}
          {!selected && searching && teamId && anyDocs && <LibraryDocs teamId={teamId} productId={null} productName={null} query={query} trigger={docsTrigger} />}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader icon={LibraryBig} title={t('nav.demo_library')} subtitle={t('demos.library.subtitle')} />
      <div className="relative flex-1 overflow-y-auto bg-gray-100 p-3 dark:bg-gray-900 md:overflow-hidden md:p-4">{body}</div>
    </div>
  )
}
