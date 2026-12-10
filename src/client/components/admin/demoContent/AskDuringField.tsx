import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Goal, Link2, Package, Search, TextSearch, X } from 'lucide-react'
import { api } from '../../../lib/api.js'
import { cn } from '../../../lib/utils.js'
import { Spinner } from '../../ui/spinner.js'
import { FieldLabel } from '../FormSection.js'
import { ALL_PRODUCTS_ID } from '../../../../shared/demoContent.js'
import {
  askLabels, asksInTargets, toggleStepAsk, toggleUseCaseAsk, type AskTargetProduct, type QuestionAsk,
} from '../../../../shared/demoQuestionLinks.js'

// Ask During (v1.584.0, src/shared/demoQuestionLinks.ts): the optional field on a Discovery
// Question and an Open-Ended Question that ties it to whole use cases or to single steps. Left
// empty, the question is matched to steps by its wording, as before.

/** Every product's use cases and steps, read once per page. Null while loading. */
export function useAskTargets(): AskTargetProduct[] | null {
  const [targets, setTargets] = useState<AskTargetProduct[] | null>(null)
  useEffect(() => {
    let cancelled = false
    void api.get<AskTargetProduct[]>('/api/playbooks/demo-use-cases/ask-targets').then((res) => { if (!cancelled) setTargets(res.data ?? []) })
    return () => { cancelled = true }
  }, [])
  return targets
}

const LINK_PILL = 'inline-flex max-w-full items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_10%,white)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-primary-light,#2563eb)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_18%,#111827)] dark:text-[var(--color-primary-dark,#60a5fa)]'
const MUTED_PILL = 'inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300'
const BOX = 'h-3.5 w-3.5 shrink-0 accent-[var(--color-primary-light,#2563eb)]'

/** Where a question is asked, as pills for its row in a Playbooks list: each tie, or "Any time" with none. */
export function AskDuringPills({ asks, targets }: { asks: readonly QuestionAsk[] | undefined; targets: readonly AskTargetProduct[] | null }) {
  const { t } = useTranslation()
  if (!targets) return null
  const labels = askLabels(asks ?? [], targets)
  if (labels.length === 0) return <span className={MUTED_PILL} title={t('admin.ask_during.any_time_hint')}><TextSearch className="h-3 w-3" />{t('admin.ask_during.any_time')}</span>
  return <>{labels.map((l) => <span key={l} className={LINK_PILL} title={t('admin.ask_during.label')}><Link2 className="h-3 w-3 shrink-0" /><span className="min-w-0 break-words">{l}</span></span>)}</>
}

export function AskDuringField({ id, targets, value, onChange }: {
  id: string
  /** The use cases this question may be tied to (already narrowed to its products). Null while loading. */
  targets: readonly AskTargetProduct[] | null
  value: readonly QuestionAsk[]
  onChange: (next: QuestionAsk[]) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  // Only what is still offered counts: a tie to a use case that is gone, or outside the question's products, is dropped on save.
  const asks = useMemo(() => asksInTargets(value, targets ?? []), [value, targets])
  const labels = useMemo(() => askLabels(asks, targets ?? []), [asks, targets])
  const needle = query.trim().toLocaleLowerCase()
  const shown = useMemo(() => (targets ?? []).map((p) => ({
    ...p,
    useCases: p.useCases
      .map((u) => (needle === '' || u.title.toLocaleLowerCase().includes(needle) ? u : { ...u, steps: u.steps.filter((s) => s.title.toLocaleLowerCase().includes(needle)) }))
      .filter((u) => needle === '' || u.title.toLocaleLowerCase().includes(needle) || u.steps.length > 0),
  })).filter((p) => p.useCases.length > 0), [targets, needle])
  const whole = (useCaseId: string) => asks.some((a) => a.stepId === null && a.useCaseId === useCaseId)

  return (
    <div className="flex flex-col gap-1">
      <FieldLabel optional htmlFor={id}>{t('admin.ask_during.label')}</FieldLabel>
      <button
        id={id} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex min-h-9 w-full items-center gap-2 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-left text-sm dark:border-gray-600 dark:bg-gray-900"
      >
        <Link2 className="h-4 w-4 shrink-0 text-[var(--color-primary-light,#2563eb)] dark:text-[var(--color-primary-dark,#60a5fa)]" />
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {targets === null ? <Spinner className="h-3 w-3" />
            : labels.length === 0 ? <span className="text-gray-500 dark:text-gray-400">{t('admin.ask_during.any_time')}</span>
              : labels.map((l) => <span key={l} className={LINK_PILL}><span className="min-w-0 break-words">{l}</span></span>)}
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && targets !== null && (
        targets.length === 0 ? (
          <p className="rounded-md border border-dashed border-gray-300 px-3 py-2 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-300">{t('admin.ask_during.none_available')}</p>
        ) : (
          <div className="overflow-hidden rounded-md border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
            <div className="flex items-center gap-2 border-b border-gray-100 px-2.5 py-1.5 dark:border-gray-800">
              <Search className="h-3.5 w-3.5 shrink-0 text-gray-400" />
              <input
                type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.ask_during.search')} aria-label={t('admin.ask_during.search')}
                className="min-w-0 flex-1 bg-transparent text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none dark:text-gray-100"
              />
              <button type="button" onClick={() => onChange([])} disabled={asks.length === 0} className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-900 disabled:opacity-40 dark:text-gray-400 dark:hover:text-gray-100">
                <X className="h-3 w-3" />{t('admin.ask_during.clear')}
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto">
              {shown.length === 0 && <p className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">{t('admin.ask_during.no_match')}</p>}
              {shown.map((p) => (
                <div key={p.productId}>
                  {(targets.length > 1) && (
                    <p className="flex items-center gap-1.5 border-b border-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-500 dark:border-gray-800 dark:text-gray-400"><Package className="h-3 w-3" />{p.productId === ALL_PRODUCTS_ID ? t('demos.all_products') : p.productName}</p>
                  )}
                  {p.useCases.map((u) => (
                    <div key={u.id} className="border-b border-gray-100 last:border-0 dark:border-gray-800">
                      <label className="flex cursor-pointer items-center gap-2 bg-gray-50 px-2.5 py-1.5 text-xs font-semibold text-gray-800 dark:bg-gray-800/60 dark:text-gray-100">
                        <input type="checkbox" className={BOX} checked={whole(u.id)} onChange={() => onChange(toggleUseCaseAsk(asks, u.id))} />
                        <Goal className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary-light,#2563eb)] dark:text-[var(--color-primary-dark,#60a5fa)]" />
                        <span className="min-w-0 flex-1 break-words">{u.title}</span>
                        <span className="shrink-0 font-normal text-gray-500 dark:text-gray-400">{t('admin.ask_during.whole_use_case')}</span>
                      </label>
                      {u.steps.map((s, i) => (
                        <label key={s.id} className={cn('flex items-center gap-2 py-1.5 pl-8 pr-2.5 text-xs text-gray-700 dark:text-gray-200', whole(u.id) ? 'opacity-60' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/40')}>
                          <input type="checkbox" className={BOX} checked={whole(u.id) || asks.some((a) => a.stepId === s.id)} disabled={whole(u.id)} onChange={() => onChange(toggleStepAsk(asks, u.id, s.id))} />
                          <span className="w-4 shrink-0 text-right tabular-nums text-gray-400">{i + 1}</span>
                          <span className="min-w-0 break-words">{s.title}</span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )
      )}
      <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.ask_during.hint')}</p>
    </div>
  )
}
