import { useTranslation } from 'react-i18next'
import { AlertTriangle, Handshake, Plus, X } from 'lucide-react'
import { presenterKey, type PlanPresenterOption } from '../../../../shared/demoPlanPage.js'
import type { DemoPresenter } from '../../../../shared/demoPeople.js'
import { cn } from '../../../lib/utils.js'
import { Select } from '../../ui/select.js'
import { HINT, THEME_BORDER, THEME_TEXT } from './planUi.js'

// Presenters (v1.534.0): one row per product with who presents it. "You" (the
// person planning) starts on every product when on the call; anyone on our
// side or a partner from "Who is on the call" can be added, and anyone can be
// taken off. A product with nobody is flagged, but the plan still saves.

const CHIP = 'inline-flex items-center gap-1 rounded-full border py-0.5 pl-2.5 pr-1 text-xs font-medium'
const CHIP_YOU = cn(CHIP, THEME_BORDER, THEME_TEXT, 'bg-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_8%,white)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_14%,#1f2937)]')
const CHIP_OURS = cn(CHIP, 'border-gray-300 bg-white text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100')
const CHIP_PARTNER = cn(CHIP, 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-200')

export function PlanPresenters({ products, options, presenters, onChange }: {
  /** The demo's products in the order picked, with what the plan keeps of each. */
  products: { id: string; name: string; steps: number; minutes: number }[]
  /** Who can present: you, our side and the partners from "Who is on the call". */
  options: readonly PlanPresenterOption[]
  presenters: readonly DemoPresenter[]
  onChange: (next: DemoPresenter[]) => void
}) {
  const { t } = useTranslation()
  if (products.length === 0) return <p className={HINT}>{t('demos.plan_page.presenters_no_products')}</p>
  const byKey = new Map(options.map((o) => [o.key, o]))
  const label = (o: PlanPresenterOption) => (o.kind === 'owner' ? t('demos.plan_page.presenters_you') : o.name)

  const remove = (productId: string, key: string) => onChange(presenters.filter((p) => !(p.productId === productId && presenterKey(p) === key)))
  const add = (productId: string, key: string) => {
    const o = byKey.get(key)
    if (!o || presenters.some((p) => p.productId === productId && presenterKey(p) === key)) return
    onChange([...presenters, { productId, kind: o.kind, name: o.name }])
  }

  return (
    <div className="flex flex-col gap-2">
      <p className={HINT}>{t('demos.plan_page.presenters_hint')}</p>
      <ul className="flex flex-col gap-2">
        {products.map((product) => {
          const on = presenters.filter((p) => p.productId === product.id && byKey.has(presenterKey(p)))
          const onKeys = new Set(on.map(presenterKey))
          const left = options.filter((o) => !onKeys.has(o.key))
          return (
            <li key={product.id} className={cn('flex flex-wrap items-start gap-3 rounded-md border p-2',
              on.length === 0 ? 'border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20' : 'border-gray-200 dark:border-gray-700')}>
              <span className="w-44 shrink-0">
                <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{product.name}</span>
                <span className={HINT}>{t('demos.plan_page.presenters_product_meta', { count: product.steps, minutes: product.minutes })}</span>
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {on.map((p) => {
                  const o = byKey.get(presenterKey(p))!
                  const name = label(o)
                  return (
                    <span key={o.key} className={o.kind === 'owner' ? CHIP_YOU : o.kind === 'partner' ? CHIP_PARTNER : CHIP_OURS}>
                      {o.kind === 'partner' && <Handshake className="h-3 w-3" aria-label={t('demos.plan_page.people_partners')} />}
                      {name}
                      <button type="button" onClick={() => remove(product.id, o.key)}
                        className="grid h-4 w-4 place-items-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                        title={o.kind === 'owner' ? t('demos.plan_page.presenters_remove_you') : t('demos.plan_page.presenters_remove', { name })}
                        aria-label={o.kind === 'owner' ? t('demos.plan_page.presenters_remove_you') : t('demos.plan_page.presenters_remove', { name })}>
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )
                })}
                {on.length === 0 && (
                  <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />{t('demos.plan_page.presenters_none')}
                  </span>
                )}
                {left.length > 0 && (
                  <span className="relative inline-flex items-center">
                    <Plus className="pointer-events-none absolute left-2 h-3 w-3 text-gray-500 dark:text-gray-400" />
                    <Select className="h-7 w-40 rounded-full border-dashed pl-6 text-xs" value=""
                      aria-label={t('demos.plan_page.presenters_add_for', { product: product.name })}
                      onChange={(e) => add(product.id, e.target.value)}>
                      <option value="">{t('demos.plan_page.presenters_add')}</option>
                      {left.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.kind === 'partner' ? t('demos.plan_page.presenters_option_partner', { name: o.name }) : label(o)}
                        </option>
                      ))}
                    </Select>
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {options.length === 1 && <p className={HINT}>{t('demos.plan_page.presenters_only_you')}</p>}
    </div>
  )
}
