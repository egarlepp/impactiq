import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, Boxes, Clock, LibraryBig, ListChecks } from 'lucide-react'
import { CardBar } from '../components/ui/card-bar.js'
import { PageHeader } from '../components/ui/page-header.js'
import { Spinner } from '../components/ui/spinner.js'
import { api } from '../lib/api.js'
import { cn } from '../lib/utils.js'
import { useTeam } from '../hooks/useTeam.js'
import { useCurrentUser } from '../hooks/useCurrentUser.js'
import { useDemosEnabled, useDemosSettled } from '../store/demos.js'
import { DemoSheetSections } from '../components/demos/DemoRunSheet.js'
import { LibraryDocs } from '../components/demos/LibraryDocs.js'
import { LibraryNav } from '../components/demos/LibraryNav.js'
import { LibraryTemplate } from '../components/demos/LibraryTemplate.js'
import { CARD, ERROR_BOX, MUTED_PILL, ProductIcon } from '../components/demos/demoUi.js'
import {
  DEMO_LIBRARY_QUERY_MAX, filterLibraryProduct, filterLibraryTemplates, groupLibraryProducts, libraryItemCount, libraryMinutes, libraryWords,
  readLibraryCategoryPrefs, type DemoLibraryCategoryPrefs, type DemoLibraryProduct,
} from '../../shared/demoLibrary.js'
import type { DemoTemplate } from '../../shared/demoTemplate.js'

// The Demo Library (docs/demos.md, phase 3), under Learn: every published
// product of the team with all of its demo content, to read and search without
// planning a demo. Read only; the content is written under Admin → Demo
// Content. The product and the search are in the URL (?product=&q=). The
// search can be carried into the copied documentation (LibraryDocs), on a
// click or Enter. The left column (LibraryNav, v1.524.0) has three categories:
// System (the products, with the system Demo Templates), My Templates and Team
// Templates; a template is read with ?template=. Which categories are shown
// and folded is a per-reader convenience kept in the browser.

const PREFS_KEY = 'impactiq.demoLibrary.categories'
function storedPrefs(): DemoLibraryCategoryPrefs {
  try { return readLibraryCategoryPrefs(JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? 'null')) } catch { return readLibraryCategoryPrefs(null) }
}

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
  const templateParam = params.get('template')
  const [prefs, setPrefs] = useState<DemoLibraryCategoryPrefs>(storedPrefs)
  const savePrefs = (next: DemoLibraryCategoryPrefs) => {
    setPrefs(next)
    try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(next)) } catch { /* private window: the choice lasts for this visit */ }
  }

  const [products, setProducts] = useState<DemoLibraryProduct[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The caller's own, the team's and the system Demo Templates. A failed read leaves the template categories empty.
  const [templates, setTemplates] = useState<DemoTemplate[]>([])
  // Goes up by one on Enter in the search box, which also searches the documentation.
  const [docsTrigger, setDocsTrigger] = useState(0)
  useEffect(() => {
    if (!enabled || !teamId) return
    let cancelled = false
    setProducts(null)
    setError(null)
    setTemplates([])
    void api.get<DemoTemplate[]>(`/api/demos/templates?teamId=${teamId}`).then((res) => { if (!cancelled && res.data) setTemplates(res.data) })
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
  const foundTemplates = useMemo(() => filterLibraryTemplates(templates, query), [templates, query])
  const template = templateParam ? foundTemplates.find((x) => x.id === templateParam) ?? null : null
  // With no product left by a search, the first template it found is opened instead.
  const selected = template ? null : found.find((p) => p.id === productParam) ?? groups[0]?.products[0] ?? null
  const shownTemplate = template ?? (!selected && searching ? foundTemplates[0] ?? null : null)
  // The header's totals are the whole product's, whatever the search leaves of it.
  const whole = products?.find((p) => p.id === selected?.id) ?? selected
  // Documentation is offered for the product on screen, or, when the search leaves none, for all of them.
  const anyDocs = (products ?? []).some((p) => p.docs)

  const update = (next: { product?: string; template?: string; q?: string }) => {
    const copy = new URLSearchParams(params)
    if (next.product !== undefined) { copy.set('product', next.product); copy.delete('template') }
    if (next.template !== undefined) { copy.set('template', next.template); copy.delete('product') }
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
        <LibraryNav
          query={query} onQuery={(q) => update({ q })} onEnter={() => setDocsTrigger((n) => n + 1)}
          groups={groups} templates={foundTemplates}
          selected={shownTemplate ? { kind: 'template', id: shownTemplate.id } : selected ? { kind: 'product', id: selected.id } : null}
          onSelect={(next) => update(next.kind === 'product' ? { product: next.id } : { template: next.id })}
          prefs={prefs} onPrefs={savePrefs}
        />

        <div className="min-w-0 flex-1 md:overflow-y-auto">
          {shownTemplate && <LibraryTemplate key={shownTemplate.id} template={shownTemplate} library={products} onOpenProduct={(id) => update({ product: id, q: '' })} />}
          {selected && (
            <div className="flex w-full flex-col gap-4">
              <section className={CARD}>
                <CardBar className={selected.tagline || searching ? 'mb-2 justify-start gap-2' : '-mb-4 justify-start gap-2 rounded-b-[7px]'}>
                  <ProductIcon product={selected} className="h-5 w-5 shrink-0" />
                  <h2 className="min-w-0 break-words text-lg font-semibold text-gray-900 dark:text-gray-100">{selected.name}</h2>
                  {selected.moduleLabel && <span className={MUTED_PILL}><Boxes className="h-3 w-3" />{selected.moduleLabel}</span>}
                  <span className={MUTED_PILL}><ListChecks className="h-3 w-3" />{t('demos.library.steps_count', { count: (whole ?? selected).steps.length })}</span>
                  <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.minutes', { count: libraryMinutes(whole ?? selected) })}</span>
                </CardBar>
                {selected.tagline && <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{selected.tagline}</p>}
                {searching && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.library.filtered', { count: libraryItemCount(selected), query: query.trim() })}</p>}
              </section>
              <DemoSheetSections
                key={selected.id}
                emptySteps={searching ? null : t('demos.library.no_steps')}
                content={{
                  products: [selected],
                  useCases: selected.useCases,
                  steps: selected.steps,
                  discovery: selected.discovery,
                  closingQuestions: selected.closingQuestion.trim() ? [{ productId: selected.id, productName: selected.name, question: selected.closingQuestion }] : [],
                  objections: selected.objections,
                  competitors: selected.competitors,
                  rescue: selected.rescue,
                  valueStatements: selected.valueStatements,
                  stories: selected.stories,
                  openQuestions: selected.openQuestions,
                }}
              />
              {searching && teamId && whole?.docs && <LibraryDocs teamId={teamId} productId={selected.id} productName={selected.name} query={query} trigger={docsTrigger} />}
            </div>
          )}
          {!selected && !shownTemplate && searching && teamId && anyDocs && <LibraryDocs teamId={teamId} productId={null} productName={null} query={query} trigger={docsTrigger} />}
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
