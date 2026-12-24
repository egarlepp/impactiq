import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, LibraryBig, Search } from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import type { DocSearchHit } from '../../../shared/docSources.js'
import { CARD } from './demoUi.js'
import { DocHitCard } from './DocHits.js'

type Lookup = { state: 'idle' | 'loading' | 'done' | 'error'; hits: DocSearchHit[]; error?: string }

/**
 * The Demo Library's search carried into the copied documentation (v1.512.0).
 * The library itself is searched in the browser as you type; the documentation
 * is searched on the server (full-text search, no AI call) and only when asked:
 * a click here, or Enter in the search box (`trigger` goes up by one).
 * `productId` keeps it to one product's sources; without it, every product of
 * the team's library is covered.
 */
export function LibraryDocs({ teamId, productId, productName, query, trigger }: {
  teamId: string
  productId: string | null
  productName: string | null
  query: string
  trigger: number
}) {
  const { t } = useTranslation()
  const [found, setFound] = useState<Lookup>({ state: 'idle', hits: [] })
  // Only the answer to the latest search is shown, whichever request comes back last.
  const turn = useRef(0)
  const q = query.trim()

  const search = () => {
    if (!q) return
    const mine = ++turn.current
    setFound({ state: 'loading', hits: [] })
    const params = new URLSearchParams({ teamId, q })
    if (productId) params.set('productId', productId)
    void api.get<DocSearchHit[]>(`/api/demos/library/docs?${params.toString()}`).then((res) => {
      if (mine !== turn.current) return
      setFound(res.data ? { state: 'done', hits: res.data } : { state: 'error', hits: [], error: res.error ?? 'errors.network' })
    })
  }

  // Other words or another product: what was found no longer answers them.
  useEffect(() => { turn.current++; setFound({ state: 'idle', hits: [] }) }, [q, productId, teamId])
  // Enter in the library's search box asks for the documentation too.
  const seen = useRef(trigger)
  useEffect(() => {
    if (trigger === seen.current) return
    seen.current = trigger
    search()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger])

  return (
    <section className={cn(CARD, 'flex flex-col gap-3')} aria-live="polite">
      <CardBar className="mb-0">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <LibraryBig className="h-4 w-4 text-sky-600 dark:text-sky-400" />{t('demos.library.docs_title')}
        </h3>
        <Button type="button" size="sm" variant="outline" disabled={found.state === 'loading'} onClick={search}>
          {found.state === 'loading' ? <Spinner className="h-3.5 w-3.5" /> : <Search className="h-3.5 w-3.5" />}
          {t(found.state === 'loading' ? 'demos.run.rescue_docs_loading' : 'demos.library.docs_search')}
        </Button>
      </CardBar>
      {found.state === 'idle' && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {productName ? t('demos.library.docs_hint', { query: q, product: productName }) : t('demos.library.docs_hint_all', { query: q })}
        </p>
      )}
      {found.state === 'error' && <p className="flex items-start gap-2 text-sm text-rose-700 dark:text-rose-300"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t(found.error ?? 'errors.network')}</p>}
      {found.state === 'done' && found.hits.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.rescue_docs_none')}</p>}
      {found.hits.map((hit) => <DocHitCard key={hit.chunkId} hit={hit} />)}
    </section>
  )
}
