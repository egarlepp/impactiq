import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, Heading, Package, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { api } from '../../../lib/api.js'
import type { PlaybookSection } from '../../../lib/playbookSections.js'
import { ApprovalButton, ApprovalPills, UserCreatedGroup, canDelete, canEdit, saveApproval, splitApproved } from './ContentApproval.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { Spinner } from '../../ui/spinner.js'
import { SingleSelect } from '../../ui/single-select.js'
import { FormSaveBar } from '../FormSection.js'
import { PlaybookIntro } from './PlaybookIntro.js'
import { PlaybookListCard } from './PlaybookCard.js'
import { MUTED_PILL } from './ProductContentShell.js'
import { ProductScopeField, ProductScopePills, scopeIsSet, type ProductScope } from './ProductScopeField.js'
import type { ProductOption } from './useProductContent.js'
import type { ApprovalKind } from '../../../../shared/demoApproval.js'
import type { ScriptLibraryItem } from '../../../../shared/demoScriptLibrary.js'

// One page of a script library (Playbooks → Build The Script, v1.543.0):
// Open-Ended Questions, Value Statements, Stories. Each item is for every
// product or the products it names, and follows the approval rule. The page
// loads the list, filters by product, splits off the User Created group and
// owns the add / edit dialog; what an item is made of comes from the caller.

const ALL = 'all'
const NONE = 'none'
const LIST = 'divide-y divide-gray-100 dark:divide-gray-800'
const BOXED = 'rounded-md border border-gray-200 dark:border-gray-700'

export interface ScopedLibraryConfig<T extends ScriptLibraryItem, F> {
  /** `/api/playbooks/<name>` */
  endpoint: string
  kind: ApprovalKind
  /** The page's key in the Playbooks menu, which names its list. */
  section: PlaybookSection
  icon: ComponentType<{ className?: string }>
  /** Locale prefix holding title, description, add, add_title, edit_title, empty, empty_hint, no_match, delete_confirm, filter_all and orphan_warning. */
  i18n: string
  max: number
  blank: F
  toForm: (item: T) => F
  /** Names of the required fields still empty. */
  missing: (form: F) => string[]
  /** What to send for the item's own fields. */
  body: (form: F, scope: ProductScope) => Record<string, unknown>
  /** The item's name in the delete question. */
  label: (item: T) => string
  /** Order of the list after a save; left as the server sent it when absent. */
  sort?: (a: T, b: T) => number
  /** Headings to list the items under; one flat list when absent. */
  groups?: (items: T[]) => { label: string; items: T[] }[]
  renderRow: (item: T) => ReactNode
  /** Pills after the row's product pills. */
  renderPills?: (item: T) => ReactNode
  /** `items` is the whole list, for a field that offers what is already there. */
  renderFields: (form: F, set: (patch: Partial<F>) => void, items: T[]) => ReactNode
  /** Fields under the product choice, for one that depends on it. */
  renderAfterScope?: (form: F, set: (patch: Partial<F>) => void, scope: ProductScope) => ReactNode
  /** Buttons beside Add; `replace` swaps the whole list. */
  actions?: (ctx: { items: T[]; replace: (next: T[]) => void; busy: boolean }) => ReactNode
  /** A note under the toolbar. */
  notice?: ReactNode
  dialogClassName?: string
}

export function ScopedLibraryPage<T extends ScriptLibraryItem, F>({ config }: { config: ScopedLibraryConfig<T, F> }) {
  const { t } = useTranslation()
  const { endpoint, i18n, icon: Icon } = config
  const [products, setProducts] = useState<ProductOption[]>([])
  const [items, setItems] = useState<T[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [filter, setFilter] = useState(ALL)
  // null = closed, 'new' = adding, otherwise the item being edited.
  const [editing, setEditing] = useState<'new' | T | null>(null)
  const [form, setForm] = useState<F>(config.blank)
  const [scope, setScope] = useState<ProductScope>({ allProducts: true, productIds: [] })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<T[]>(endpoint),
    ]).then(([list, rows]) => {
      if (cancelled) return
      if (!list.data || !rows.data) setError(list.error ?? rows.error)
      setProducts([...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)))
      setItems(rows.data ?? [])
    })
    return () => { cancelled = true }
  }, [endpoint])

  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products])
  const shown = useMemo(() => (items ?? []).filter((i) => (
    filter === NONE ? !scopeIsSet(i) : filter === ALL || i.allProducts || i.productIds.includes(filter)
  )), [items, filter])
  const orphans = (items ?? []).filter((i) => !scopeIsSet(i)).length

  function open(item: 'new' | T) {
    const wide = filter === ALL || filter === NONE
    setForm(item === 'new' ? config.blank : config.toForm(item))
    setScope(item === 'new' ? { allProducts: wide, productIds: wide ? [] : [filter] } : { allProducts: item.allProducts, productIds: item.productIds })
    setFormError(null)
    setEditing(item)
  }

  const missing = [...config.missing(form), ...(scopeIsSet(scope) ? [] : [t('admin.demo_rescue.field_products')])]

  async function save() {
    if (!editing || !items || missing.length > 0) return
    setSaving(true)
    setFormError(null)
    const clean = { allProducts: scope.allProducts, productIds: scope.allProducts ? [] : scope.productIds }
    const res = editing === 'new'
      ? await api.post<T>(endpoint, { ...config.body(form, clean), ...clean })
      : await api.patch<T>(`${endpoint}/${editing.id}`, { ...config.body(form, clean), scope: clean })
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    const next = editing === 'new' ? [...items, saved] : items.map((i) => (i.id === saved.id ? saved : i))
    setItems(config.sort ? next.sort(config.sort) : next)
    setEditing(null)
  }

  async function remove(item: T) {
    if (!items || !window.confirm(t(`${i18n}.delete_confirm`, { label: config.label(item) }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`${endpoint}/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setItems(items.filter((i) => i.id !== item.id))
  }

  async function approve(item: T, approved: boolean) {
    if (!items) return
    setBusyId(item.id)
    setError(null)
    const result = await saveApproval(config.kind, item.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setItems(items.map((x) => (x.id === item.id ? { ...x, approval: result } : x)))
  }

  const { approved, userCreated } = splitApproved(shown)

  const row = (item: T) => (
    <li key={item.id} className="flex flex-wrap items-start gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        {config.renderRow(item)}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <ProductScopePills value={item} productName={productName} />
          {config.renderPills?.(item)}
          <ApprovalPills item={item} />
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {busyId === item.id && <Spinner className="h-3.5 w-3.5" />}
        <ApprovalButton item={item} disabled={busyId !== null} onChange={(next) => { void approve(item, next) }} />
        {canEdit(item) && (
          <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => open(item)} title={t('common.edit')} aria-label={t('common.edit')}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
        {canDelete(item) && (
          <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => { void remove(item) }} title={t('common.delete')} aria-label={t('common.delete')}>
            <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
          </Button>
        )}
      </div>
    </li>
  )

  const list = (rows: T[]) => {
    if (!config.groups) return <ul className={LIST}>{rows.map(row)}</ul>
    return (
      <div className="flex flex-col gap-3">
        {config.groups(rows).map((g) => (
          <div key={g.label}>
            {g.label && <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200"><Heading className="h-3.5 w-3.5 text-gray-400 dark:text-gray-500" />{g.label}</p>}
            <ul className={`${LIST} ${BOXED}`}>{g.items.map(row)}</ul>
          </div>
        ))}
      </div>
    )
  }

  const header = (
    <PlaybookIntro>{t(`${i18n}.description`)}</PlaybookIntro>
  )

  if (!items) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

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
        <SingleSelect
          label={t('admin.demo_rescue.filter_label')}
          labelIcon={Package}
          value={filter}
          onChange={setFilter}
          options={[
            { value: ALL, label: t(`${i18n}.filter_all`) },
            ...products.map((p) => ({ value: p.id, label: p.name })),
            ...(orphans > 0 ? [{ value: NONE, label: t('admin.demo_rescue.filter_none', { count: orphans }) }] : []),
          ]}
        />
        <span className={MUTED_PILL}><Icon className="h-3 w-3" />{t('admin.demo_rescue.count', { shown: shown.length, total: items.length })}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {config.actions?.({ items, replace: setItems, busy: busyId !== null })}
          <Button size="sm" onClick={() => open('new')} disabled={items.length >= config.max}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t(`${i18n}.add`)}
          </Button>
        </div>
      </div>

      {config.notice}

      {orphans > 0 && (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t(`${i18n}.orphan_warning`, { count: orphans })}</span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <Icon className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t(`${i18n}.empty`)}</p>
          <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t(`${i18n}.empty_hint`)}</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">{t(`${i18n}.no_match`)}</p>
      ) : (
        <>
          <PlaybookListCard section={config.section} count={approved.length} approvedOnly={userCreated.length > 0} flush={!config.groups}>
            {list(approved)}
          </PlaybookListCard>
          <UserCreatedGroup key={filter} count={userCreated.length}>{list(userCreated)}</UserCreatedGroup>
        </>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t(`${i18n}.add_title`) : t(`${i18n}.edit_title`)}
        titleIcon={Icon}
        className={config.dialogClassName ?? 'max-w-xl'}
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          {config.renderFields(form, (patch) => setForm((prev) => ({ ...prev, ...patch })), items)}
          <ProductScopeField name={`${config.kind}-scope`} value={scope} products={products} onChange={setScope} />
          {config.renderAfterScope?.(form, (patch) => setForm((prev) => ({ ...prev, ...patch })), scope)}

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
            <Button type="submit" size="sm" disabled={saving || missing.length > 0}>
              {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {t('common.save')}
            </Button>
          </FormSaveBar>
        </form>
      </Dialog>
    </section>
  )
}
