import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Globe, LayoutTemplate, Search, SearchX, User, Users, X, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import {
  DEMO_LIBRARY_CATEGORIES, DEMO_LIBRARY_QUERY_MAX, libraryItemCount, toggleLibraryCategoryShown,
  type DemoLibraryCategory, type DemoLibraryCategoryPrefs, type DemoLibraryGroup,
} from '../../../shared/demoLibrary.js'
import type { DemoTemplate } from '../../../shared/demoTemplate.js'
import { CARD, MUTED_PILL, ProductIcon } from './demoUi.js'

// The Demo Library's left column (v1.524.0): the search, then three
// categories. System is the read-only library of published products, with the
// system Demo Templates under it; My Templates and Team Templates list the
// reader's own and the team's. The icon buttons on top show or hide a
// category (their names are on hover), and one button folds or opens them all.
// Read only: templates are kept on the Plan a Demo form.

export const LIBRARY_CATEGORY_ICON: Record<DemoLibraryCategory, LucideIcon> = { system: Globe, personal: User, team: Users }

const ICON_BUTTON = 'inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500'
const ICON_ON = 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200'
const ICON_OFF = 'border-gray-300 bg-white text-gray-400 hover:text-gray-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-500 dark:hover:text-gray-200'
const ROW = 'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors'
const ROW_ON = 'bg-indigo-50 font-semibold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200'
const ROW_OFF = 'text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700'
const SUBHEAD = 'px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const EMPTY = 'px-2 py-1 text-xs text-gray-500 dark:text-gray-400'

export type LibrarySelection = { kind: 'product' | 'template'; id: string } | null

export function LibraryNav({ query, onQuery, onEnter, groups, templates, selected, onSelect, prefs, onPrefs }: {
  query: string
  onQuery: (q: string) => void
  /** Enter in the search box: the search is also carried into the documentation. */
  onEnter: () => void
  /** The products the search leaves, under their type. */
  groups: DemoLibraryGroup[]
  /** The templates the search leaves, every scope. */
  templates: DemoTemplate[]
  selected: LibrarySelection
  onSelect: (next: { kind: 'product' | 'template'; id: string }) => void
  prefs: DemoLibraryCategoryPrefs
  onPrefs: (next: DemoLibraryCategoryPrefs) => void
}) {
  const { t } = useTranslation()
  const searching = query.trim() !== ''
  const shown = DEMO_LIBRARY_CATEGORIES.filter((c) => !prefs.hidden.includes(c))
  const allFolded = shown.every((c) => prefs.folded.includes(c))
  const byScope = (scope: DemoLibraryCategory) => templates.filter((x) => x.scope === scope)
  const productCount = groups.reduce((n, g) => n + g.products.length, 0)
  const count = (c: DemoLibraryCategory) => byScope(c).length + (c === 'system' ? productCount : 0)
  const nothing = searching && shown.every((c) => count(c) === 0)
  const foldAll = () => onPrefs({ ...prefs, folded: allFolded ? [] : [...DEMO_LIBRARY_CATEGORIES] })
  const fold = (c: DemoLibraryCategory) => onPrefs({ ...prefs, folded: prefs.folded.includes(c) ? prefs.folded.filter((x) => x !== c) : [...prefs.folded, c] })

  const templateRows = (list: DemoTemplate[]) => (
    <ul className="flex flex-col gap-0.5">
      {list.map((x) => {
        const on = selected?.kind === 'template' && selected.id === x.id
        return (
          <li key={x.id}>
            <button type="button" onClick={() => onSelect({ kind: 'template', id: x.id })} aria-current={on ? 'true' : undefined} title={x.description || undefined} className={cn(ROW, on ? ROW_ON : ROW_OFF)}>
              <LayoutTemplate className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
              <span className="min-w-0 flex-1 break-words">{x.name}</span>
              <span className={MUTED_PILL} title={t('demos.templates.products_count', { count: x.products.length })}>{x.products.length}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )

  const body = (c: DemoLibraryCategory) => {
    const own = byScope(c)
    if (c !== 'system') return own.length > 0 ? templateRows(own) : <p className={EMPTY}>{searching ? t('demos.library.no_results') : t(`demos.library.empty_${c}`)}</p>
    if (productCount === 0 && own.length === 0) return <p className={EMPTY}>{t('demos.library.no_results')}</p>
    return (
      <div className="flex flex-col gap-3">
        {groups.map((g) => (
          <div key={g.family ?? ''}>
            {(g.family || groups.length > 1) && <p className={SUBHEAD}>{g.family ?? t('demos.library.no_type')}</p>}
            <ul className="flex flex-col gap-0.5">
              {g.products.map((p) => {
                const on = selected?.kind === 'product' && selected.id === p.id
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => onSelect({ kind: 'product', id: p.id })} aria-current={on ? 'true' : undefined} className={cn(ROW, on ? ROW_ON : ROW_OFF)}>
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
        {own.length > 0 && (
          <div>
            <p className={SUBHEAD}>{t('demos.templates.group_system')}</p>
            {templateRows(own)}
          </div>
        )}
      </div>
    )
  }

  return (
    <aside className={cn(CARD, 'flex shrink-0 flex-col gap-3 p-3 md:w-72 md:overflow-y-auto')}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search" value={query} maxLength={DEMO_LIBRARY_QUERY_MAX} onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onEnter() }}
          placeholder={t('demos.library.search_placeholder')} aria-label={t('demos.library.search_placeholder')}
          className="w-full rounded-md border border-gray-300 bg-white py-1.5 pl-8 pr-8 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:placeholder:text-gray-500 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" onClick={() => onQuery('')} title={t('demos.library.search_clear')} aria-label={t('demos.library.search_clear')} className="absolute right-1.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <div role="group" aria-label={t('demos.library.show_label')} className="flex items-center gap-1">
          {DEMO_LIBRARY_CATEGORIES.map((c) => {
            const Icon = LIBRARY_CATEGORY_ICON[c]
            const on = !prefs.hidden.includes(c)
            const label = t(on ? 'demos.library.category_hide' : 'demos.library.category_show', { name: t(`demos.library.category.${c}`) })
            return (
              <button key={c} type="button" onClick={() => onPrefs(toggleLibraryCategoryShown(prefs, c))} aria-pressed={on} title={label} aria-label={label} className={cn(ICON_BUTTON, on ? ICON_ON : ICON_OFF)}>
                <Icon className="h-4 w-4" />
              </button>
            )
          })}
        </div>
        <button
          type="button" onClick={foldAll} aria-pressed={allFolded}
          title={t(allFolded ? 'demos.library.expand_all' : 'demos.library.collapse_all')} aria-label={t(allFolded ? 'demos.library.expand_all' : 'demos.library.collapse_all')}
          className={cn(ICON_BUTTON, ICON_OFF, 'ml-auto')}
        >
          {allFolded ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
        </button>
      </div>

      {nothing ? (
        <p className="flex items-start gap-2 text-sm text-gray-500 dark:text-gray-400"><SearchX className="mt-0.5 h-4 w-4 shrink-0" />{t('demos.library.no_results')}</p>
      ) : (
        <nav aria-label={t('demos.library.products_label')} className="flex flex-col gap-2">
          {shown.map((c) => {
            const Icon = LIBRARY_CATEGORY_ICON[c]
            // A search opens every category, so a match is never hidden in a folded one.
            const open = searching || !prefs.folded.includes(c)
            return (
              <section key={c} className="rounded-md border border-gray-200 dark:border-gray-700">
                <button
                  type="button" onClick={() => fold(c)} aria-expanded={open} disabled={searching}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:cursor-default disabled:hover:bg-transparent dark:text-gray-100 dark:hover:bg-gray-700/60 dark:disabled:hover:bg-transparent"
                >
                  {open ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />}
                  <Icon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span className="min-w-0 flex-1 break-words">{t(`demos.library.category.${c}`)}</span>
                  <span className={MUTED_PILL}>{count(c)}</span>
                </button>
                {open && <div className="border-t border-gray-200 p-2 dark:border-gray-700">{body(c)}</div>}
              </section>
            )
          })}
        </nav>
      )}
    </aside>
  )
}
