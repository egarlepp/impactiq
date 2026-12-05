import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, Lock, Package, Pencil, Plus, Save, Target, Trash2, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { ApprovalButton, ApprovalPills, ApprovedHeading, UserCreatedGroup, canDelete, canEdit, saveApproval, splitApproved } from './demoContent/ContentApproval.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { SingleSelect } from '../ui/single-select.js'
import { DEMO_LABEL_MAX, DEMO_OUTCOMES_MAX, type DemoOutcome } from '../../../shared/demoContent.js'
import { EXPECTED_OUTCOME_KEYS } from '../../../shared/demoRecord.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL } from './demoContent/ProductContentShell.js'
import { ProductScopeField, ProductScopePills, scopeIsSet, type ProductScope } from './demoContent/ProductScopeField.js'
import type { ProductOption } from './demoContent/useProductContent.js'

// Playbooks → Outcomes (v1.537.0, docs/demos.md). What a demo is expected to
// lead to. Every install has the built-in list (EXPECTED_OUTCOME_KEYS), shown
// here read only; the ones added on this page are offered below it when
// planning, for every product or for the products picked here.

const ALL = 'all'
const NONE = 'none'

export function DemoOutcomesConfig() {
  const { t } = useTranslation()
  const [products, setProducts] = useState<ProductOption[]>([])
  const [outcomes, setOutcomes] = useState<DemoOutcome[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [filter, setFilter] = useState(ALL)
  // null = closed, 'new' = adding, otherwise the outcome being edited.
  const [editing, setEditing] = useState<'new' | DemoOutcome | null>(null)
  const [label, setLabel] = useState('')
  const [scope, setScope] = useState<ProductScope>({ allProducts: true, productIds: [] })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<DemoOutcome[]>('/api/playbooks/demo-outcomes'),
    ]).then(([list, rows]) => {
      if (cancelled) return
      if (!list.data || !rows.data) setError(list.error ?? rows.error)
      setProducts([...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)))
      setOutcomes(rows.data ?? [])
    })
    return () => { cancelled = true }
  }, [])

  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products])
  const shown = useMemo(() => (outcomes ?? []).filter((p) => (
    filter === NONE ? !scopeIsSet(p) : filter === ALL || p.allProducts || p.productIds.includes(filter)
  )), [outcomes, filter])
  const orphans = (outcomes ?? []).filter((p) => !scopeIsSet(p)).length

  function open(item: 'new' | DemoOutcome) {
    setLabel(item === 'new' ? '' : item.label)
    setScope(item === 'new'
      ? { allProducts: filter === ALL || filter === NONE, productIds: filter === ALL || filter === NONE ? [] : [filter] }
      : { allProducts: item.allProducts, productIds: item.productIds })
    setFormError(null)
    setEditing(item)
  }

  const missing = [
    ...(label.trim() ? [] : [t('admin.demo_outcomes.field_label')]),
    ...(scopeIsSet(scope) ? [] : [t('admin.demo_rescue.field_products')]),
  ]

  async function save() {
    if (!editing || !outcomes || missing.length > 0) return
    setSaving(true)
    setFormError(null)
    const clean = { allProducts: scope.allProducts, productIds: scope.allProducts ? [] : scope.productIds }
    const res = editing === 'new'
      ? await api.post<DemoOutcome>('/api/playbooks/demo-outcomes', { label: label.trim(), ...clean })
      : await api.patch<DemoOutcome>(`/api/playbooks/demo-outcomes/${editing.id}`, { label: label.trim(), scope: clean })
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    const next = editing === 'new' ? [...outcomes, saved] : outcomes.map((p) => (p.id === saved.id ? saved : p))
    setOutcomes(next.sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase())))
    setEditing(null)
  }

  async function remove(item: DemoOutcome) {
    if (!outcomes || !window.confirm(t('admin.demo_outcomes.delete_confirm', { label: item.label }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-outcomes/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setOutcomes(outcomes.filter((p) => p.id !== item.id))
  }

  async function approve(item: DemoOutcome, approved: boolean) {
    if (!outcomes) return
    setBusyId(item.id)
    setError(null)
    const result = await saveApproval('outcomes', item.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setOutcomes(outcomes.map((x) => (x.id === item.id ? { ...x, approval: result } : x)))
  }

  const { approved, userCreated } = splitApproved(shown)

  const outcomeRow = (item: DemoOutcome) => (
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
        <Target className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_outcomes.title')}</h2>
      </div>
      <p className="mb-3 max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('admin.demo_outcomes.description')}</p>
    </>
  )

  if (!outcomes) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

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
            { value: ALL, label: t('admin.demo_outcomes.filter_all') },
            ...products.map((p) => ({ value: p.id, label: p.name })),
            ...(orphans > 0 ? [{ value: NONE, label: t('admin.demo_rescue.filter_none', { count: orphans }) }] : []),
          ]}
        />
        <span className={MUTED_PILL}><Target className="h-3 w-3" />{t('admin.demo_rescue.count', { shown: shown.length, total: outcomes.length })}</span>
        <div className="ml-auto">
          <Button size="sm" onClick={() => open('new')} disabled={outcomes.length >= DEMO_OUTCOMES_MAX}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_outcomes.add')}
          </Button>
        </div>
      </div>

      <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/50">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Lock className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400" />
          <h3 className="text-xs font-semibold text-gray-700 dark:text-gray-200">{t('admin.demo_outcomes.builtin_title')}</h3>
          <span className={MUTED_PILL}><Target className="h-3 w-3" />{EXPECTED_OUTCOME_KEYS.length}</span>
        </div>
        <p className="mb-2 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_outcomes.builtin_hint')}</p>
        <ul className="flex flex-wrap gap-1.5">
          {EXPECTED_OUTCOME_KEYS.map((key) => (
            <li key={key} className={MUTED_PILL}><Target className="h-3 w-3" />{t(`demos.outcome.${key}`)}</li>
          ))}
        </ul>
      </div>

      {orphans > 0 && (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('admin.demo_outcomes.orphan_warning', { count: orphans })}</span>
        </div>
      )}

      {outcomes.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <Target className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_outcomes.empty')}</p>
          <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_outcomes.empty_hint')}</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">{t('admin.demo_outcomes.no_match')}</p>
      ) : (
        <>
          {userCreated.length > 0 && <ApprovedHeading count={approved.length} />}
          {approved.length > 0 && (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-900">{approved.map(outcomeRow)}</ul>
          )}
          <UserCreatedGroup key={filter} count={userCreated.length}>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-900">{userCreated.map(outcomeRow)}</ul>
          </UserCreatedGroup>
        </>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_outcomes.add_title') : t('admin.demo_outcomes.edit_title')}
        titleIcon={Target}
        className="max-w-xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-outcome-label">{t('admin.demo_outcomes.field_label')}</FieldLabel>
            <Input id="demo-outcome-label" value={label} maxLength={DEMO_LABEL_MAX} onChange={(e) => setLabel(e.target.value)} placeholder={t('admin.demo_outcomes.field_label_placeholder')} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_outcomes.field_label_hint')}</p>
          </div>
          <ProductScopeField name="demo-outcome-scope" value={scope} products={products} onChange={setScope} />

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
