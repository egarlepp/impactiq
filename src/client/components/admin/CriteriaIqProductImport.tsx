import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, CheckSquare, Download, Link2, Plus, RefreshCw, Square, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Spinner } from '../ui/spinner.js'

// Playbooks → Products → Import from CriteriaIQ. Shows what an import would do,
// item by item, before anything changes; the server reads CriteriaIQ again
// when Import is pressed.

type ItemState = 'new' | 'match' | 'linked'

interface ImportItem {
  ref: string
  kind: 'solution' | 'component'
  name: string
  family: string
  moduleLabel: string | null
  description: string | null
  state: ItemState
  productId: string | null
  productName: string | null
  upToDate: boolean
}

interface ImportCounts { created: number; linked: number; updated: number; unchanged: number; missing: number }

const STATE_CLASS: Record<ItemState | 'done', string> = {
  new: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300',
  match: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  linked: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
  done: 'border-gray-200 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400',
}

function StatePill({ item }: { item: ImportItem }) {
  const { t } = useTranslation()
  const key = item.upToDate ? 'done' : item.state
  const Icon = key === 'done' ? CheckCircle2 : key === 'new' ? Plus : key === 'match' ? Link2 : RefreshCw
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATE_CLASS[key]}`}>
      <Icon className="h-3 w-3" />
      {t(`admin.products.import.state_${key}`)}
    </span>
  )
}

export function CriteriaIqProductImport({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<ImportItem[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<ImportCounts | null>(null)

  async function load() {
    setItems(null)
    setError(null)
    const res = await api.get<{ items: ImportItem[] }>('/api/playbooks/products/criteriaiq-import')
    if (res.error || !res.data) { setError(res.error ?? t('admin.products.import.failed')); setItems([]); return }
    setItems(res.data.items)
    setSelected(new Set(res.data.items.filter((i) => !i.upToDate).map((i) => i.ref)))
  }

  useEffect(() => {
    if (!open) return
    setResult(null)
    void load()
    // Reload only when the drawer opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const selectable = useMemo(() => (items ?? []).filter((i) => !i.upToDate), [items])
  const groups = useMemo(() => {
    const map = new Map<string, ImportItem[]>()
    for (const i of items ?? []) map.set(i.family, [...(map.get(i.family) ?? []), i])
    return [...map.entries()]
  }, [items])

  function toggle(ref: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(ref)) next.delete(ref)
      else next.add(ref)
      return next
    })
  }

  async function run() {
    if (selected.size === 0) return
    setImporting(true)
    setError(null)
    const res = await api.post<ImportCounts>('/api/playbooks/products/criteriaiq-import', { refs: [...selected] })
    setImporting(false)
    if (res.error || !res.data) { setError(res.error ?? t('admin.products.import.failed')); return }
    setResult(res.data)
    onImported()
    void load()
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('admin.products.import.title')} titleIcon={Download}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-gray-600 dark:text-gray-400">{t('admin.products.import.intro')}</p>

        {result && (
          <p className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {t('admin.products.import.result', { created: result.created, linked: result.linked, updated: result.updated })}
              {result.missing > 0 && ` ${t('admin.products.import.result_missing', { count: result.missing })}`}
            </span>
          </p>
        )}
        {error && (
          <p className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </p>
        )}

        {items === null && <div className="flex justify-center py-8"><Spinner className="h-5 w-5" /></div>}
        {items !== null && items.length === 0 && !error && (
          <p className="text-sm text-gray-500 dark:text-gray-400">{t('admin.products.import.empty')}</p>
        )}

        {items !== null && items.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {t('admin.products.import.selected', { count: selected.size, total: selectable.length })}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setSelected(new Set(selectable.map((i) => i.ref)))} disabled={selectable.length === 0}>
                  <CheckSquare className="h-4 w-4" />
                  {t('admin.products.import.select_all')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
                  <Square className="h-4 w-4" />
                  {t('admin.products.import.select_none')}
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              {groups.map(([family, list]) => (
                <div key={family} className="rounded-md border border-gray-200 dark:border-gray-700">
                  <div className="border-b border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                    {family}
                  </div>
                  <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                    {list.map((item) => (
                      <li key={item.ref}>
                        <label className={`flex items-start gap-3 px-3 py-2 ${item.upToDate ? 'opacity-60' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50'}`}>
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900"
                            checked={selected.has(item.ref)}
                            disabled={item.upToDate || importing}
                            onChange={() => toggle(item.ref)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-gray-900 dark:text-gray-100">{item.moduleLabel ?? item.family}</span>
                            {item.productName && item.productName !== item.name && (
                              <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                                {t('admin.products.import.existing_product', { name: item.productName })}
                              </span>
                            )}
                            {item.description && (
                              <span className="block truncate text-xs text-gray-500 dark:text-gray-400" title={item.description}>{item.description}</span>
                            )}
                          </span>
                          <StatePill item={item} />
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
          <Button variant="outline" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
            {t('common.close')}
          </Button>
          <Button size="sm" onClick={() => void run()} disabled={importing || selected.size === 0}>
            {importing ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}
            {t('admin.products.import.run', { count: selected.size })}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
