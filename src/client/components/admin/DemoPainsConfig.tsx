import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, Flame, Package, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { ApprovalButton, ApprovalPills, ApprovedHeading, UserCreatedGroup, canDelete, canEdit, saveApproval, splitApproved } from './demoContent/ContentApproval.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { SingleSelect } from '../ui/single-select.js'
import { DEMO_LABEL_MAX, DEMO_PAINS_MAX, type DemoPain } from '../../../shared/demoContent.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL } from './demoContent/ProductContentShell.js'
import { ProductScopeField, ProductScopePills, scopeIsSet, type ProductScope } from './demoContent/ProductScopeField.js'
import type { ProductOption } from './demoContent/useProductContent.js'

// Playbooks → Demo Content → Pains (docs/demos.md, phase 2). The problem a demo is
// aimed at. A presenter picks one when planning; each pain is for every
// product or for the products picked here.

const ALL = 'all'
const NONE = 'none'

export function DemoPainsConfig() {
  const { t } = useTranslation()
  const [products, setProducts] = useState<ProductOption[]>([])
  const [pains, setPains] = useState<DemoPain[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [filter, setFilter] = useState(ALL)
  // null = closed, 'new' = adding, otherwise the pain being edited.
  const [editing, setEditing] = useState<'new' | DemoPain | null>(null)
  const [label, setLabel] = useState('')
  const [scope, setScope] = useState<ProductScope>({ allProducts: true, productIds: [] })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<DemoPain[]>('/api/playbooks/demo-pains'),
    ]).then(([list, rows]) => {
      if (cancelled) return
      if (!list.data || !rows.data) setError(list.error ?? rows.error)
      setProducts([...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)))
      setPains(rows.data ?? [])
    })
    return () => { cancelled = true }
  }, [])

  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products])
  const shown = useMemo(() => (pains ?? []).filter((p) => (
    filter === NONE ? !scopeIsSet(p) : filter === ALL || p.allProducts || p.productIds.includes(filter)
  )), [pains, filter])
  const orphans = (pains ?? []).filter((p) => !scopeIsSet(p)).length

  function open(item: 'new' | DemoPain) {
    setLabel(item === 'new' ? '' : item.label)
    setScope(item === 'new'
      ? { allProducts: filter === ALL || filter === NONE, productIds: filter === ALL || filter === NONE ? [] : [filter] }
      : { allProducts: item.allProducts, productIds: item.productIds })
    setFormError(null)
    setEditing(item)
  }

  const missing = [
    ...(label.trim() ? [] : [t('admin.demo_pains.field_label')]),
    ...(scopeIsSet(scope) ? [] : [t('admin.demo_rescue.field_products')]),
  ]

  async function save() {
    if (!editing || !pains || missing.length > 0) return
    setSaving(true)
    setFormError(null)
    const clean = { allProducts: scope.allProducts, productIds: scope.allProducts ? [] : scope.productIds }
    const res = editing === 'new'
      ? await api.post<DemoPain>('/api/playbooks/demo-pains', { label: label.trim(), ...clean })
      : await api.patch<DemoPain>(`/api/playbooks/demo-pains/${editing.id}`, { label: label.trim(), scope: clean })
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    const next = editing === 'new' ? [...pains, saved] : pains.map((p) => (p.id === saved.id ? saved : p))
    setPains(next.sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase())))
    setEditing(null)
  }

  async function remove(item: DemoPain) {
    if (!pains || !window.confirm(t('admin.demo_pains.delete_confirm', { label: item.label }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-pains/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setPains(pains.filter((p) => p.id !== item.id))
  }

  async function approve(item: DemoPain, approved: boolean) {
    if (!pains) return
    setBusyId(item.id)
    setError(null)
    const result = await saveApproval('pains', item.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setPains(pains.map((x) => (x.id === item.id ? { ...x, approval: result } : x)))
  }

  const { approved, userCreated } = splitApproved(shown)

  const painRow = (item: DemoPain) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-0 text-sm font-medium text-gray-900 dark:text-gray-100">{item.label}</span>
              <span className="flex flex-wrap items-center gap-1.5"><ProductScopePills value={item} productName={productName} /><ApprovalPills item={item} /></span>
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

  const header = (
    <>
      <div className="mb-2 flex items-center gap-2">
        <Flame className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_pains.title')}</h2>
      </div>
      <p className="mb-3 max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('admin.demo_pains.description')}</p>
    </>
  )

  if (!pains) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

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
            { value: ALL, label: t('admin.demo_pains.filter_all') },
            ...products.map((p) => ({ value: p.id, label: p.name })),
            ...(orphans > 0 ? [{ value: NONE, label: t('admin.demo_rescue.filter_none', { count: orphans }) }] : []),
          ]}
        />
        <span className={MUTED_PILL}><Flame className="h-3 w-3" />{t('admin.demo_rescue.count', { shown: shown.length, total: pains.length })}</span>
        <div className="ml-auto">
          <Button size="sm" onClick={() => open('new')} disabled={pains.length >= DEMO_PAINS_MAX}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_pains.add')}
          </Button>
        </div>
      </div>

      {orphans > 0 && (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('admin.demo_pains.orphan_warning', { count: orphans })}</span>
        </div>
      )}

      {pains.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <Flame className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_pains.empty')}</p>
          <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_pains.empty_hint')}</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">{t('admin.demo_pains.no_match')}</p>
      ) : (
        <>
          {userCreated.length > 0 && <ApprovedHeading count={approved.length} />}
          {approved.length > 0 && (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-900">{approved.map(painRow)}</ul>
          )}
          <UserCreatedGroup key={filter} count={userCreated.length}>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-900">{userCreated.map(painRow)}</ul>
          </UserCreatedGroup>
        </>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_pains.add_title') : t('admin.demo_pains.edit_title')}
        titleIcon={Flame}
        className="max-w-xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-pain-label">{t('admin.demo_pains.field_label')}</FieldLabel>
            <Input id="demo-pain-label" value={label} maxLength={DEMO_LABEL_MAX} onChange={(e) => setLabel(e.target.value)} placeholder={t('admin.demo_pains.field_label_placeholder')} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_pains.field_label_hint')}</p>
          </div>
          <ProductScopeField name="demo-pain-scope" value={scope} products={products} onChange={setScope} />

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
