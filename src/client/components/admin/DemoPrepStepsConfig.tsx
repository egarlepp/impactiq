import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowDown, ArrowUp, Eye, Globe, MonitorCheck, Pencil, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { ApprovalButton, ApprovalPills, UserCreatedGroup, canDelete, canEdit, saveApproval, splitApproved } from './demoContent/ContentApproval.js'
import { Button } from '../ui/button.js'
import { CardBar } from '../ui/card-bar.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL } from './demoContent/ProductContentShell.js'
import { ProductScopeField, ProductScopePills, scopeIsSet, type ProductScope } from './demoContent/ProductScopeField.js'
import type { ProductOption } from './demoContent/useProductContent.js'
import { PlaybookIntro } from './demoContent/PlaybookIntro.js'
import { DemoPrepChecks } from '../demos/DemoPrepChecks.js'
import { STAGE_BG } from '../demos/demoRunUi.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import { checksForProducts, PREP_STEP_LABEL_MAX, PREP_STEPS_MAX, prepStepText, type DemoPrepStep } from '../../../shared/demoPrepSteps.js'

// Playbooks → Before You Share (v1.638.0, src/shared/demoPrepSteps.ts): the checklist the Green
// room shows after Start Demo. The list on the left, what a presenter sees on the right. Each
// step is for every demo or for chosen products, and follows the approval rule pains use.

const CARD = 'rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900'
const ERROR = 'flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'
const LIST = 'divide-y divide-gray-100 dark:divide-gray-800'
const EVERY: ProductScope = { allProducts: true, productIds: [] }

export function DemoPrepStepsConfig() {
  const { t } = useTranslation()
  const [products, setProducts] = useState<ProductOption[]>([])
  const [items, setItems] = useState<DemoPrepStep[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // null = closed, 'new' = adding, else the step being edited.
  const [editing, setEditing] = useState<DemoPrepStep | 'new' | null>(null)
  const [draft, setDraft] = useState<{ label: string; scope: ProductScope }>({ label: '', scope: EVERY })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [viewed, setViewed] = useState('')

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<DemoPrepStep[]>('/api/playbooks/demo-prep-steps'),
    ]).then(([list, rows]) => {
      if (cancelled) return
      if (!list.data || !rows.data) setError(list.error ?? rows.error)
      const sorted = [...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))
      setProducts(sorted)
      setViewed(sorted[0]?.id ?? '')
      setItems(rows.data ?? [])
    })
    return () => { cancelled = true }
  }, [])

  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products])

  if (!items) return <section><PlaybookIntro>{t('admin.demo_prep_steps.description')}</PlaybookIntro><div className="flex justify-center p-6"><Spinner /></div></section>

  const { approved, userCreated } = splitApproved(items)
  const missing = [
    ...(draft.label.trim() ? [] : [t('admin.demo_prep_steps.field_label')]),
    ...(scopeIsSet(draft.scope) ? [] : [t('admin.demo_rescue.field_products')]),
  ]

  function open(item: DemoPrepStep | 'new') {
    setDraft(item === 'new' ? { label: '', scope: EVERY } : { label: prepStepText(item, t), scope: { allProducts: item.allProducts, productIds: item.productIds } })
    setFormError(null)
    setEditing(item)
  }

  async function save(resetText = false) {
    if (!editing || !items || (!resetText && missing.length > 0)) return
    setSaving(true)
    setFormError(null)
    const scope = { allProducts: draft.scope.allProducts, productIds: draft.scope.allProducts ? [] : draft.scope.productIds }
    const text = draft.label.trim()
    const item = editing === 'new' ? null : editing
    // A base step keeps reading from the locale files while its text is unchanged.
    const unchangedBase = item?.key && !item.label && text === prepStepText(item, t)
    const res = item
      ? await api.patch<DemoPrepStep>(`/api/playbooks/demo-prep-steps/${item.id}`, { label: resetText || unchangedBase ? null : text, scope })
      : await api.post<DemoPrepStep>('/api/playbooks/demo-prep-steps', { label: text, ...scope })
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    setItems(item ? items.map((s) => (s.id === saved.id ? saved : s)) : [...items, saved])
    setEditing(null)
  }

  async function remove(item: DemoPrepStep) {
    if (!items || !window.confirm(t('admin.demo_prep_steps.delete_confirm', { label: prepStepText(item, t) }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-prep-steps/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setItems(items.filter((s) => s.id !== item.id))
    if (editing !== 'new' && editing?.id === item.id) setEditing(null)
  }

  async function approve(item: DemoPrepStep, next: boolean) {
    if (!items) return
    setBusyId(item.id)
    setError(null)
    const result = await saveApproval('prep_steps', item.id, next)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setItems(items.map((s) => (s.id === item.id ? { ...s, approval: result } : s)))
  }

  /** Swaps with the next step the presenter sees, so a waiting step in between never makes a click do nothing. */
  async function move(item: DemoPrepStep, step: -1 | 1) {
    if (!items) return
    const other = approved[approved.findIndex((s) => s.id === item.id) + step]
    if (!other) return
    const ids = items.map((s) => (s.id === item.id ? other.id : s.id === other.id ? item.id : s.id))
    setBusyId(item.id)
    setError(null)
    const res = await api.put<DemoPrepStep[]>('/api/playbooks/demo-prep-steps/order', { ids })
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setItems(res.data)
  }

  const form = (
    <form className="flex flex-col gap-3 border-b border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/50" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <div className="flex flex-col gap-1">
        <FieldLabel required htmlFor="prep-step-label">{t('admin.demo_prep_steps.field_label')}</FieldLabel>
        <Input id="prep-step-label" autoFocus value={draft.label} maxLength={PREP_STEP_LABEL_MAX} placeholder={t('admin.demo_prep_steps.field_placeholder')} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
        {editing !== 'new' && editing?.key && editing.label && (
          <button type="button" className="inline-flex w-fit items-center gap-1 text-[11px] text-gray-600 underline hover:text-gray-900 dark:text-gray-300 dark:hover:text-gray-100" disabled={saving} onClick={() => { void save(true) }}>
            <RotateCcw className="h-3 w-3" />{t('admin.demo_prep_steps.reset_text')}
          </button>
        )}
      </div>
      <ProductScopeField name="prep-step-scope" value={draft.scope} products={products} onChange={(scope) => setDraft({ ...draft, scope })} />
      {formError && <div className={ERROR}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(formError, { defaultValue: formError })}</span></div>}
      <FormSaveBar missing={missing}>
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)} disabled={saving}><X className="mr-1 h-3.5 w-3.5" />{t('common.cancel')}</Button>
        <Button type="submit" size="sm" disabled={saving || missing.length > 0}>{saving ? <Spinner className="mr-1 h-3.5 w-3.5" /> : <Save className="mr-1 h-3.5 w-3.5" />}{t('common.save')}</Button>
      </FormSaveBar>
    </form>
  )

  const icon = (Icon: typeof ArrowUp, label: string, onClick: () => void, disabled = false, className = '') => (
    <Button size="sm" variant="ghost" disabled={busyId !== null || disabled} onClick={onClick} title={label} aria-label={label}><Icon className={cn('h-3.5 w-3.5', className)} /></Button>
  )
  const row = (list: DemoPrepStep[]) => (item: DemoPrepStep, index: number) => (
    <li key={item.id}>
      {editing !== 'new' && editing?.id === item.id ? form : (
        <div className="flex items-center gap-2 px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 break-words text-sm font-medium text-gray-900 dark:text-gray-100">{prepStepText(item, t)}</span>
            {item.allProducts ? <span className={MUTED_PILL}><Globe className="h-3 w-3" />{t('admin.demo_prep_steps.every_demo')}</span> : <ProductScopePills value={item} productName={productName} />}
            <ApprovalPills item={item} />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {busyId === item.id && <Spinner className="h-3.5 w-3.5" />}
            <ApprovalButton item={item} disabled={busyId !== null} onChange={(next) => { void approve(item, next) }} />
            {list === approved && icon(ArrowUp, t('admin.demo_review_choices.move_up'), () => { void move(item, -1) }, index === 0)}
            {list === approved && icon(ArrowDown, t('admin.demo_review_choices.move_down'), () => { void move(item, 1) }, index === list.length - 1)}
            {canEdit(item) && icon(Pencil, t('common.edit'), () => open(item))}
            {canDelete(item) && icon(Trash2, t('common.delete'), () => { void remove(item) }, false, 'text-red-600 dark:text-red-400')}
          </div>
        </div>
      )}
    </li>
  )

  return (
    <section>
      <PlaybookIntro>{t('admin.demo_prep_steps.description')}</PlaybookIntro>
      {error && <div className={cn(ERROR, 'mb-3')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
      <div className="flex flex-col items-stretch gap-4 xl:flex-row xl:items-start">
        <div className={cn(CARD, 'min-w-0 xl:flex-1')}>
          <CardBar pad="none" className="justify-start gap-2 px-3">
            <MonitorCheck className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} />
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_prep_steps.list_title')}</h3>
            <Button size="sm" className="ml-auto" onClick={() => open('new')} disabled={items.length >= PREP_STEPS_MAX}><Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_prep_steps.add')}</Button>
          </CardBar>
          {editing === 'new' && form}
          {approved.length === 0
            ? <p className="p-4 text-center text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_prep_steps.empty')}</p>
            : <ul className={LIST}>{approved.map(row(approved))}</ul>}
          {userCreated.length > 0 && (
            <div className="p-3 pt-0">
              <UserCreatedGroup count={userCreated.length}>
                <ul className={LIST}>{userCreated.map(row(userCreated))}</ul>
              </UserCreatedGroup>
            </div>
          )}
        </div>

        <aside className={cn(CARD, 'xl:w-[372px] xl:shrink-0')}>
          <CardBar pad="none" className="justify-start gap-2 px-3">
            <Eye className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} />
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_prep_steps.preview_title')}</h3>
          </CardBar>
          <div className="flex flex-col gap-3 p-3">
            {products.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="prep-step-view" className="shrink-0 text-sm font-medium text-gray-800 dark:text-gray-200">{t('admin.demo_prep_steps.preview_for')}</label>
                <Select id="prep-step-view" className="min-w-0 flex-1" value={viewed} onChange={(e) => setViewed(e.target.value)}>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </div>
            )}
            <div className={cn('rounded-xl px-5 py-4 text-white', STAGE_BG)}>
              <h4 className="text-lg font-semibold">{t('demos.green_room.before')}</h4>
              <DemoPrepChecks key={viewed} checks={checksForProducts(approved, products.filter((p) => p.id === viewed))} />
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}
