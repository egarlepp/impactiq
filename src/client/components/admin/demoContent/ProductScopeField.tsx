import { useTranslation } from 'react-i18next'
import { AlertTriangle, Globe, Package } from 'lucide-react'
import { FieldLabel } from '../FormSection.js'
import { MUTED_PILL, PILL } from './ProductContentShell.js'
import type { ProductOption } from './useProductContent.js'

// Demo content that is not owned by one product (Rescue Me answers, pains) is
// for every product or for the products picked here. The form field and the
// row pills are shared so both pages say it the same way.

export const WARN_PILL = `${PILL} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`

export interface ProductScope {
  allProducts: boolean
  productIds: string[]
}

/** True when the scope names every product or at least one. */
export const scopeIsSet = (scope: ProductScope) => scope.allProducts || scope.productIds.length > 0

export function ProductScopeField({ name, value, products, onChange }: {
  /** Radio group name, unique on the page. */
  name: string
  value: ProductScope
  products: ProductOption[]
  onChange: (next: ProductScope) => void
}) {
  const { t } = useTranslation()
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1"><FieldLabel required>{t('admin.demo_rescue.field_products')}</FieldLabel></legend>
      <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
        <input type="radio" name={name} className="h-4 w-4 border-gray-300 dark:border-gray-600" checked={value.allProducts} onChange={() => onChange({ ...value, allProducts: true })} />
        {t('admin.demo_rescue.scope_all')}
      </label>
      <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
        <input type="radio" name={name} className="h-4 w-4 border-gray-300 dark:border-gray-600" checked={!value.allProducts} onChange={() => onChange({ ...value, allProducts: false })} />
        {t('admin.demo_rescue.scope_some')}
      </label>
      {!value.allProducts && (
        <div className="ml-6 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {products.length === 0 && <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_rescue.no_products')}</p>}
          {products.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input
                type="checkbox" className="h-4 w-4 rounded border-gray-300 dark:border-gray-600" checked={value.productIds.includes(p.id)}
                onChange={(e) => onChange({ ...value, productIds: e.target.checked ? [...value.productIds, p.id] : value.productIds.filter((id) => id !== p.id) })}
              />
              {p.name}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  )
}

/** The pills on a row that say which products an item is for. */
export function ProductScopePills({ value, productName }: { value: ProductScope; productName: Map<string, string> }) {
  const { t } = useTranslation()
  if (value.allProducts) return <span className={MUTED_PILL}><Globe className="h-3 w-3" />{t('admin.demo_rescue.every_product')}</span>
  if (value.productIds.length === 0) return <span className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('admin.demo_rescue.no_product')}</span>
  return <>{value.productIds.map((id) => <span key={id} className={MUTED_PILL}><Package className="h-3 w-3" />{productName.get(id) ?? id}</span>)}</>
}
