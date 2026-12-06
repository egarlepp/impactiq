import { useCurrentUser } from '../../../hooks/useCurrentUser.js'
import type { ComponentType, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowDown, ArrowUp, Boxes, CircleDashed, Package, Pencil, Plus, Trash2 } from 'lucide-react'
import { ALL_PRODUCTS_ID } from '../../../../shared/demoContent.js'
import { Button } from '../../ui/button.js'
import { Spinner } from '../../ui/spinner.js'
import { SingleSelect } from '../../ui/single-select.js'
import type { OrderedItem, ProductContent } from './useProductContent.js'
import { ApprovalButton, ApprovalPills, ApprovedHeading, UserCreatedGroup, canDelete, canEdit, splitApproved } from './ContentApproval.js'

// The page frame shared by Demo Content pages that keep an ordered list per
// product: heading, product picker, Add button, empty states and the numbered
// rows with move / edit / delete. The page supplies each row's body and its
// own editor dialog (as children).

export const PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium'
export const MUTED_PILL = `${PILL} border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300`

interface Props<T extends OrderedItem> {
  state: ProductContent<T>
  icon: ComponentType<{ className?: string }>
  title: string
  description: string
  addLabel: string
  /** Shown when there are no products at all. */
  noProductsText: string
  emptyText: (productName: string) => string
  emptyHint: string
  /** The most items one product can hold; Add is disabled at the limit. */
  max: number
  onAdd: () => void
  onEdit: (item: T) => void
  deleteConfirm: (item: T) => string
  renderRow: (item: T) => ReactNode
  /** Extra buttons beside Add (shown for the list on screen). */
  actions?: ReactNode
  children?: ReactNode
}

export function ProductContentShell<T extends OrderedItem>({
  state, icon: Icon, title, description, addLabel, noProductsText, emptyText, emptyHint, max, onAdd, onEdit, deleteConfirm, renderRow, actions, children,
}: Props<T>) {
  const { t } = useTranslation()
  // Products are added under Admin → Products by App Admins, so only they get the link there.
  const isAppAdmin = !!useCurrentUser().user?.isAppAdmin
  const { products, counts, productId, setProductId, product, allProducts, items, error, busyId, remove, move, approve } = state
  const { approved, userCreated } = splitApproved(items ?? [])

  // One row. `index` is its place in the approved list; null for a row in User Created, which has no order.
  const row = (item: T, index: number | null) => (
    <li key={item.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 sm:flex-nowrap dark:border-gray-700 dark:bg-gray-900">
      {index !== null && (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gray-100 text-xs font-semibold tabular-nums text-gray-700 dark:bg-gray-800 dark:text-gray-200">
          {index + 1}
        </span>
      )}
      <div className="min-w-0 flex-1">
        {renderRow(item)}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden"><ApprovalPills item={item} /></div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {busyId === item.id && <Spinner className="h-3.5 w-3.5" />}
        <ApprovalButton item={item} disabled={busyId !== null} onChange={(next) => { void approve(item, next) }} />
        {index !== null && (
          <>
            <Button size="sm" variant="ghost" disabled={index === 0 || busyId !== null} onClick={() => { void move(index, -1) }} title={t('admin.demo_steps.move_up')} aria-label={t('admin.demo_steps.move_up')}>
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="ghost" disabled={index === approved.length - 1 || busyId !== null} onClick={() => { void move(index, 1) }} title={t('admin.demo_steps.move_down')} aria-label={t('admin.demo_steps.move_down')}>
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
          </>
        )}
        {canEdit(item) && (
          <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => onEdit(item)} title={t('common.edit')} aria-label={t('common.edit')}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
        {canDelete(item) && (
          <Button
            size="sm" variant="ghost" disabled={busyId !== null} title={t('common.delete')} aria-label={t('common.delete')}
            onClick={() => { if (window.confirm(deleteConfirm(item))) void remove(item) }}
          >
            <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
          </Button>
        )}
      </div>
    </li>
  )

  const header = (
    <>
      <div className="mb-2 flex items-center gap-2">
        <Icon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
      </div>
      <p className="mb-3 max-w-prose text-sm text-gray-500 dark:text-gray-400">{description}</p>
    </>
  )

  if (!products) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

  return (
    <section>
      {header}

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(error, { defaultValue: error })}</span>
        </div>
      )}

      {products.length === 0 && (
        // No products yet: content for All products can still be written.
        <p className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-gray-300 bg-white px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
          <Package className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
          <span>{noProductsText}</span>
          {isAppAdmin && (
            <a href="/admin?section=products" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400">
              <Package className="h-3.5 w-3.5" />{t('admin.demo_steps.open_products')}
            </a>
          )}
        </p>
      )}

      {(
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SingleSelect
              label={t('admin.demo_steps.product_label')}
              labelIcon={Package}
              value={productId}
              onChange={setProductId}
              options={[
                // Content for every product, listed first (v1.541.0).
                { value: ALL_PRODUCTS_ID, label: t('admin.demo_steps.product_option', { name: t('demos.all_products'), count: counts[ALL_PRODUCTS_ID] ?? 0 }) },
                ...products.map((p) => ({
                  value: p.id,
                  label: t('admin.demo_steps.product_option', { name: p.name, count: counts[p.id] ?? 0 }),
                })),
              ]}
            />
            {allProducts && (
              <span className={MUTED_PILL}>
                <Boxes className="h-3 w-3" />{t('admin.demo_content.all_products_hint')}
              </span>
            )}
            {product && (
              <span className={MUTED_PILL}>
                <CircleDashed className="h-3 w-3" />
                {t('admin.demo_steps.product_status', { status: t(`admin.products.demo_status_${product.demoStatus}`) })}
              </span>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {actions}
              <Button size="sm" onClick={onAdd} disabled={!items || items.length >= max}>
                <Plus className="mr-1 h-3.5 w-3.5" />{addLabel}
              </Button>
            </div>
          </div>

          {!items ? (
            <div className="flex justify-center p-6"><Spinner /></div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
              <Icon className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
              <p className="text-sm text-gray-600 dark:text-gray-300">{emptyText(allProducts ? t('demos.all_products') : product?.name ?? '')}</p>
              <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{emptyHint}</p>
            </div>
          ) : (
            <>
              {userCreated.length > 0 && <ApprovedHeading count={approved.length} />}
              {approved.length === 0 && (
                <p className="rounded-lg border border-dashed border-gray-300 bg-white p-4 text-center text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">{t('admin.demo_approval.none_approved')}</p>
              )}
              <ol className="flex flex-col gap-2">
                {approved.map((item, index) => row(item, index))}
              </ol>
              <UserCreatedGroup key={productId} count={userCreated.length}>
                <ul className="flex flex-col gap-2">
                  {userCreated.map((item) => row(item, null))}
                </ul>
              </UserCreatedGroup>
            </>
          )}
        </>
      )}

      {children}
    </section>
  )
}
