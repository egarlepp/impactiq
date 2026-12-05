import { useCurrentUser } from '../../hooks/useCurrentUser.js'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle, AlertTriangle, ArrowDown, ArrowUp, CircleDashed, Clock, Flag, Layers, ListChecks, ListOrdered, MessageSquareText,
  MousePointerClick, Package, Pencil, Play, Plus, Save, Trash2, X,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { ApprovalButton, ApprovalPills, ApprovedHeading, UserCreatedGroup, canDelete, canEdit, isApproved, saveApproval, splitApproved } from './demoContent/ContentApproval.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import { SingleSelect } from '../ui/single-select.js'
import { ColorPicker } from '../ui/color-picker.js'
import { DynamicIcon, IconPicker } from '../ui/icon-picker.js'
import { STEP_ROLES, type StepRole } from '../../../shared/demoPlan.js'
import {
  DEMO_STEPS_PER_PRODUCT_MAX, DEMO_STEP_CHECK_IN_MAX, DEMO_STEP_DO_ACTION_MAX, DEMO_STEP_DO_DETAIL_MAX, DEMO_STEP_KEY_POINT_MAX,
  DEMO_STEP_LIST_MAX, DEMO_STEP_MAX_MINUTES, DEMO_STEP_TALK_MAX, DEMO_STEP_TITLE_MAX, DEMO_STEP_WHY_MAX, cleanDoSteps, cleanLines,
  isStepRole, summarizeDemoSteps, type DemoDoStep, type DemoStep,
} from '../../../shared/demoSteps.js'
import type { ProductDemoStatus } from '../../../shared/demos.js'
import { FieldLabel, FormSaveBar, FormSection, FormSectionsToolbar, useFormSections } from './FormSection.js'

// Playbooks → Demo Content → Demo Steps (docs/demos.md, phase 2). Pick a product,
// then write its demo as ordered steps: what to say, what to do on screen, the
// points to land and a question to check in with.

interface ProductOption {
  id: string
  name: string
  demoStatus: ProductDemoStatus
  isActive: boolean
}

interface StepForm {
  title: string
  durationMinutes: string
  optional: boolean
  role: StepRole
  talkTrack: string[]
  doSteps: DemoDoStep[]
  keyPoints: string[]
  why: string
  checkIn: string
  icon: string | null
  iconColor: string | null
}

const EMPTY_FORM: StepForm = {
  title: '', durationMinutes: '5', optional: false, role: 'core', talkTrack: [''], doSteps: [{ action: '', nav: '', tip: '' }],
  keyPoints: [''], why: '', checkIn: '', icon: null, iconColor: null,
}

const ROLE_ICON: Record<StepRole, typeof Play> = { opening: Play, core: Layers, closing: Flag }
const ROLE_CLASS: Record<StepRole, string> = {
  opening: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  core: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300',
  closing: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
}
const PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium'
const MUTED_PILL = `${PILL} border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300`

function formOf(step: DemoStep): StepForm {
  return {
    title: step.title,
    durationMinutes: String(step.durationMinutes),
    optional: step.optional,
    role: step.role,
    talkTrack: step.talkTrack.length > 0 ? step.talkTrack : [''],
    doSteps: step.doSteps.length > 0 ? step.doSteps : [{ action: '', nav: '', tip: '' }],
    keyPoints: step.keyPoints.length > 0 ? step.keyPoints : [''],
    why: step.why,
    checkIn: step.checkIn,
    icon: step.icon,
    iconColor: step.iconColor,
  }
}

function minutesOf(form: StepForm): number | null {
  if (!/^\d{1,3}$/.test(form.durationMinutes.trim())) return null
  const n = Number(form.durationMinutes.trim())
  return n <= DEMO_STEP_MAX_MINUTES ? n : null
}

/** A list of one-line or multi-line entries with add and remove. */
function LinesEditor({ lines, onChange, maxLength, multiline, addLabel, removeLabel, placeholder }: {
  lines: string[]
  onChange: (next: string[]) => void
  maxLength: number
  multiline?: boolean
  addLabel: string
  removeLabel: string
  placeholder?: string
}) {
  const set = (i: number, v: string) => onChange(lines.map((l, j) => (j === i ? v : l)))
  return (
    <div className="flex flex-col gap-2">
      {lines.map((line, i) => (
        <div key={i} className="flex items-start gap-2">
          <span className="mt-2 w-5 shrink-0 text-right text-[11px] tabular-nums text-gray-400 dark:text-gray-500">{i + 1}</span>
          {multiline
            ? <Textarea rows={2} value={line} maxLength={maxLength} placeholder={placeholder} onChange={(e) => set(i, e.target.value)} />
            : <Input value={line} maxLength={maxLength} placeholder={placeholder} onChange={(e) => set(i, e.target.value)} />}
          <Button
            type="button" size="sm" variant="ghost" title={removeLabel} aria-label={removeLabel}
            onClick={() => onChange(lines.length > 1 ? lines.filter((_, j) => j !== i) : [''])}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      {lines.length < DEMO_STEP_LIST_MAX && (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={() => onChange([...lines, ''])}>
            <Plus className="mr-1 h-3.5 w-3.5" />{addLabel}
          </Button>
        </div>
      )}
    </div>
  )
}

export function DemoStepsConfig() {
  const { t } = useTranslation()
  // Products are added under Admin → Products by App Admins, so only they get the link there.
  const isAppAdmin = !!useCurrentUser().user?.isAppAdmin
  const [products, setProducts] = useState<ProductOption[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [productId, setProductId] = useState('')
  const [steps, setSteps] = useState<DemoStep[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // null = closed, 'new' = adding, otherwise the step being edited.
  const [editing, setEditing] = useState<'new' | DemoStep | null>(null)
  const [form, setForm] = useState<StepForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const sections = useFormSections('demoStep', { basics: true, say: true, do: true })

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<{ productId: string; count: number }[]>('/api/playbooks/demo-steps/summary'),
    ]).then(([list, summary]) => {
      if (cancelled) return
      if (!list.data) { setError(list.error); setProducts([]); return }
      if (!summary.data) setError(summary.error)
      const byId: Record<string, number> = {}
      for (const row of summary.data ?? []) byId[row.productId] = row.count
      const sorted = [...list.data].sort((a, b) => a.name.localeCompare(b.name))
      setProducts(sorted)
      setCounts(byId)
      // Open on a product that already has steps, else the first one.
      setProductId((sorted.find((p) => (byId[p.id] ?? 0) > 0) ?? sorted[0])?.id ?? '')
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!productId) { setSteps(null); return }
    let cancelled = false
    setSteps(null)
    void api.get<DemoStep[]>(`/api/playbooks/demo-steps?productId=${encodeURIComponent(productId)}`).then((res) => {
      // A slow answer for a product the admin has since switched away from is dropped.
      if (cancelled) return
      if (res.data) setSteps(res.data)
      else { setError(res.error); setSteps([]) }
    })
    return () => { cancelled = true }
  }, [productId])

  const product = products?.find((p) => p.id === productId) ?? null
  // Totals and warnings count approved steps only: the others are not in any demo yet.
  const summary = useMemo(() => summarizeDemoSteps((steps ?? []).filter(isApproved)), [steps])

  function applySteps(next: DemoStep[]) {
    setSteps(next)
    setCounts((c) => ({ ...c, [productId]: next.length }))
  }

  function openNew() {
    setForm(EMPTY_FORM)
    setFormError(null)
    setEditing('new')
  }

  function openEdit(step: DemoStep) {
    setForm(formOf(step))
    setFormError(null)
    setEditing(step)
  }

  const minutes = minutesOf(form)
  const missing = [
    ...(form.title.trim() ? [] : [t('admin.demo_steps.field_title')]),
    ...(minutes === null ? [t('admin.demo_steps.field_minutes')] : []),
  ]

  async function save() {
    if (!editing || !steps || minutes === null || !form.title.trim()) return
    setSaving(true)
    setFormError(null)
    const body = {
      title: form.title.trim(),
      durationMinutes: minutes,
      optional: form.optional,
      role: form.role,
      talkTrack: cleanLines(form.talkTrack),
      doSteps: cleanDoSteps(form.doSteps),
      keyPoints: cleanLines(form.keyPoints),
      why: form.why.trim(),
      checkIn: form.checkIn.trim(),
      icon: form.icon,
      iconColor: form.iconColor,
    }
    const res = editing === 'new'
      ? await api.post<DemoStep>('/api/playbooks/demo-steps', { productId, ...body })
      : await api.patch<DemoStep>(`/api/playbooks/demo-steps/${editing.id}`, body)
    setSaving(false)
    if (!res.data) { setFormError(res.error); return }
    const saved = res.data
    applySteps(editing === 'new' ? [...steps, saved] : steps.map((s) => (s.id === saved.id ? saved : s)))
    setEditing(null)
  }

  async function remove(step: DemoStep) {
    if (!steps || !window.confirm(t('admin.demo_steps.delete_confirm', { title: step.title }))) return
    setBusyId(step.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-steps/${step.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    applySteps(steps.filter((s) => s.id !== step.id).map((s, i) => ({ ...s, position: i })))
  }

  async function move(index: number, delta: -1 | 1) {
    if (!steps) return
    // Only approved steps are ordered by hand; the ones in User Created keep their place after them.
    const { approved, userCreated } = splitApproved(steps)
    const target = index + delta
    if (target < 0 || target >= approved.length) return
    const next = [...approved]
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    setBusyId(moved.id)
    setError(null)
    const res = await api.post<DemoStep[]>('/api/playbooks/demo-steps/reorder', { productId, ids: [...next, ...userCreated].map((s) => s.id) })
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    applySteps(res.data)
  }

  async function approve(step: DemoStep, approved: boolean) {
    if (!steps) return
    setBusyId(step.id)
    setError(null)
    const result = await saveApproval('steps', step.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setSteps(steps.map((s) => (s.id === step.id ? { ...s, approval: result } : s)))
  }

  const { approved, userCreated } = splitApproved(steps ?? [])

  // One row. `index` is its place among the approved steps; null for a step in User Created, which has no order.
  const stepRow = (step: DemoStep, index: number | null) => {
    const RoleIcon = ROLE_ICON[step.role]
    return (
      <li key={step.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 sm:flex-nowrap dark:border-gray-700 dark:bg-gray-900">
        {index !== null && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gray-100 text-xs font-semibold tabular-nums text-gray-700 dark:bg-gray-800 dark:text-gray-200">
            {index + 1}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {step.icon && (
              <DynamicIcon
                name={step.icon}
                className={`h-4 w-4 shrink-0 ${step.iconColor ? '' : 'text-indigo-600 dark:text-indigo-400'}`}
                style={step.iconColor ? { color: step.iconColor } : undefined}
              />
            )}
            <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{step.title}</span>
            <span className={`${PILL} ${ROLE_CLASS[step.role]}`}><RoleIcon className="h-3 w-3" />{t(`admin.demo_steps.role_${step.role}`)}</span>
            <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('admin.demo_steps.minutes', { count: step.durationMinutes })}</span>
            {step.optional && <span className={MUTED_PILL}><CircleDashed className="h-3 w-3" />{t('admin.demo_steps.optional')}</span>}
            <ApprovalPills item={step} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
            <span className="inline-flex items-center gap-1"><MessageSquareText className="h-3 w-3" />{t('admin.demo_steps.count_talk', { count: step.talkTrack.length })}</span>
            <span className="inline-flex items-center gap-1"><MousePointerClick className="h-3 w-3" />{t('admin.demo_steps.count_do', { count: step.doSteps.length })}</span>
            <span className="inline-flex items-center gap-1"><ListChecks className="h-3 w-3" />{t('admin.demo_steps.count_points', { count: step.keyPoints.length })}</span>
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {busyId === step.id && <Spinner className="h-3.5 w-3.5" />}
          <ApprovalButton item={step} disabled={busyId !== null} onChange={(next) => { void approve(step, next) }} />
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
          {canEdit(step) && (
            <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => openEdit(step)} title={t('common.edit')} aria-label={t('common.edit')}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          )}
          {canDelete(step) && (
            <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => { void remove(step) }} title={t('common.delete')} aria-label={t('common.delete')}>
              <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
            </Button>
          )}
        </div>
      </li>
    )
  }

  const header = (
    <>
      <div className="mb-2 flex items-center gap-2">
        <ListOrdered className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_steps.title')}</h2>
      </div>
      <p className="mb-3 max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('admin.demo_steps.description')}</p>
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

      {products.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <Package className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_steps.no_products')}</p>
          {isAppAdmin && (
            <a href="/admin?section=products" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
              <Package className="h-3.5 w-3.5" />{t('admin.demo_steps.open_products')}
            </a>
          )}
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SingleSelect
              label={t('admin.demo_steps.product_label')}
              labelIcon={Package}
              value={productId}
              onChange={setProductId}
              options={products.map((p) => ({
                value: p.id,
                label: t('admin.demo_steps.product_option', { name: p.name, count: counts[p.id] ?? 0 }),
              }))}
            />
            {product && (
              <span className={MUTED_PILL}>
                <CircleDashed className="h-3 w-3" />
                {t('admin.demo_steps.product_status', { status: t(`admin.products.demo_status_${product.demoStatus}`) })}
              </span>
            )}
            <div className="ml-auto">
              <Button size="sm" onClick={openNew} disabled={!steps || steps.length >= DEMO_STEPS_PER_PRODUCT_MAX}>
                <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_steps.add')}
              </Button>
            </div>
          </div>

          {!steps ? (
            <div className="flex justify-center p-6"><Spinner /></div>
          ) : steps.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
              <ListOrdered className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
              <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_steps.empty', { name: product?.name ?? '' })}</p>
              <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_steps.empty_hint')}</p>
            </div>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                <span className={MUTED_PILL}><ListOrdered className="h-3 w-3" />{t('admin.demo_steps.summary_steps', { count: summary.count })}</span>
                <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('admin.demo_steps.summary_total', { minutes: summary.totalMinutes })}</span>
                <span className={MUTED_PILL}><ListChecks className="h-3 w-3" />{t('admin.demo_steps.summary_required', { minutes: summary.requiredMinutes })}</span>
              </div>
              {(summary.openings !== 1 || summary.closings !== 1) && (
                <div className="mb-2 flex flex-col gap-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  {summary.openings === 0 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_no_opening')}</span>}
                  {summary.openings > 1 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_many_openings')}</span>}
                  {summary.closings === 0 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_no_closing')}</span>}
                  {summary.closings > 1 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_many_closings')}</span>}
                </div>
              )}
              {userCreated.length > 0 && <ApprovedHeading count={approved.length} />}
              <ol className="flex flex-col gap-2">
                {approved.map((step, index) => stepRow(step, index))}
              </ol>
              <UserCreatedGroup key={productId} count={userCreated.length}>
                <ul className="flex flex-col gap-2">
                  {userCreated.map((step) => stepRow(step, null))}
                </ul>
              </UserCreatedGroup>
            </>
          )}
        </>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_steps.add_title') : t('admin.demo_steps.edit_title')}
        titleIcon={ListOrdered}
        className="max-w-2xl"
      >
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <FormSectionsToolbar title={product?.name ?? ''} state={sections} />

          <FormSection
            id="demo-step-basics" icon={ListOrdered} color="indigo" title={t('admin.demo_steps.section_basics')}
            summary={[form.title.trim(), minutes === null ? '' : t('admin.demo_steps.minutes', { count: minutes }), t(`admin.demo_steps.role_${form.role}`)].filter(Boolean).join(' · ')}
            status={missing.length === 0 ? { kind: 'done', label: t('admin.users.sections.required_done') } : { kind: 'missing', label: t('admin.users.sections.required_missing') }}
            open={sections.isOpen('basics') || missing.length > 0} onToggle={() => sections.toggle('basics')}
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <FieldLabel required htmlFor="demo-step-title">{t('admin.demo_steps.field_title')}</FieldLabel>
                <Input id="demo-step-title" value={form.title} maxLength={DEMO_STEP_TITLE_MAX} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('admin.demo_steps.field_title_placeholder')} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <FieldLabel required htmlFor="demo-step-minutes">{t('admin.demo_steps.field_minutes')}</FieldLabel>
                  <Input id="demo-step-minutes" type="number" min={0} max={DEMO_STEP_MAX_MINUTES} value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })} />
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_minutes_hint', { max: DEMO_STEP_MAX_MINUTES })}</p>
                </div>
                <div className="flex flex-col gap-1">
                  <FieldLabel htmlFor="demo-step-role">{t('admin.demo_steps.field_role')}</FieldLabel>
                  <Select id="demo-step-role" value={form.role} onChange={(e) => { if (isStepRole(e.target.value)) setForm({ ...form, role: e.target.value }) }}>
                    {STEP_ROLES.map((r) => <option key={r} value={r}>{t(`admin.demo_steps.role_${r}`)}</option>)}
                  </Select>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(`admin.demo_steps.role_${form.role}_hint`)}</p>
                </div>
              </div>
              <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-gray-600" checked={form.optional} onChange={(e) => setForm({ ...form, optional: e.target.checked })} />
                <span>
                  {t('admin.demo_steps.field_optional')}
                  <span className="block text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_optional_hint')}</span>
                </span>
              </label>
              <div className="flex flex-wrap items-end gap-6">
                <div className="flex flex-col gap-1">
                  <FieldLabel optional>{t('admin.demo_steps.field_icon')}</FieldLabel>
                  <div className="flex items-center gap-2">
                    <IconPicker value={form.icon} onChange={(icon) => setForm({ ...form, icon })} />
                    {form.icon && (
                      <DynamicIcon
                        name={form.icon}
                        className={`h-5 w-5 ${form.iconColor ? '' : 'text-indigo-600 dark:text-indigo-400'}`}
                        style={form.iconColor ? { color: form.iconColor } : undefined}
                      />
                    )}
                  </div>
                </div>
                <ColorPicker
                  label={t('admin.demo_steps.field_icon_color')}
                  value={form.iconColor}
                  onChange={(next) => setForm({ ...form, iconColor: next })}
                  onReset={() => setForm({ ...form, iconColor: null })}
                />
              </div>
            </div>
          </FormSection>

          <FormSection
            id="demo-step-say" icon={MessageSquareText} color="teal" title={t('admin.demo_steps.section_say')}
            summary={[
              t('admin.demo_steps.count_talk', { count: cleanLines(form.talkTrack).length }),
              t('admin.demo_steps.count_points', { count: cleanLines(form.keyPoints).length }),
            ].join(' · ')}
            open={sections.isOpen('say')} onToggle={() => sections.toggle('say')}
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <FieldLabel optional htmlFor="demo-step-why">{t('admin.demo_steps.field_why')}</FieldLabel>
                <Textarea id="demo-step-why" rows={2} value={form.why} maxLength={DEMO_STEP_WHY_MAX} onChange={(e) => setForm({ ...form, why: e.target.value })} />
                <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_why_hint')}</p>
              </div>
              <div className="flex flex-col gap-1">
                <FieldLabel optional>{t('admin.demo_steps.field_talk_track')}</FieldLabel>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_talk_track_hint')}</p>
                <LinesEditor
                  multiline lines={form.talkTrack} maxLength={DEMO_STEP_TALK_MAX}
                  onChange={(talkTrack) => setForm({ ...form, talkTrack })}
                  addLabel={t('admin.demo_steps.add_talk')} removeLabel={t('admin.demo_steps.remove_line')}
                />
              </div>
              <div className="flex flex-col gap-1">
                <FieldLabel optional>{t('admin.demo_steps.field_key_points')}</FieldLabel>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_key_points_hint')}</p>
                <LinesEditor
                  lines={form.keyPoints} maxLength={DEMO_STEP_KEY_POINT_MAX}
                  onChange={(keyPoints) => setForm({ ...form, keyPoints })}
                  addLabel={t('admin.demo_steps.add_point')} removeLabel={t('admin.demo_steps.remove_line')}
                />
              </div>
              <div className="flex flex-col gap-1">
                <FieldLabel optional htmlFor="demo-step-check-in">{t('admin.demo_steps.field_check_in')}</FieldLabel>
                <Input id="demo-step-check-in" value={form.checkIn} maxLength={DEMO_STEP_CHECK_IN_MAX} onChange={(e) => setForm({ ...form, checkIn: e.target.value })} placeholder={t('admin.demo_steps.field_check_in_placeholder')} />
                <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_check_in_hint')}</p>
              </div>
            </div>
          </FormSection>

          <FormSection
            id="demo-step-do" icon={MousePointerClick} color="violet" title={t('admin.demo_steps.section_do')}
            summary={t('admin.demo_steps.count_do', { count: cleanDoSteps(form.doSteps).length })}
            open={sections.isOpen('do')} onToggle={() => sections.toggle('do')}
          >
            <div className="flex flex-col gap-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_do_hint')}</p>
              {form.doSteps.map((d, i) => {
                const set = (patch: Partial<DemoDoStep>) => setForm({ ...form, doSteps: form.doSteps.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
                return (
                  <div key={i} className="flex items-start gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
                    <span className="mt-2 w-5 shrink-0 text-right text-[11px] tabular-nums text-gray-400 dark:text-gray-500">{i + 1}</span>
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <Input value={d.action} maxLength={DEMO_STEP_DO_ACTION_MAX} onChange={(e) => set({ action: e.target.value })} placeholder={t('admin.demo_steps.do_action_placeholder')} aria-label={t('admin.demo_steps.do_action')} />
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <Input value={d.nav} maxLength={DEMO_STEP_DO_DETAIL_MAX} onChange={(e) => set({ nav: e.target.value })} placeholder={t('admin.demo_steps.do_nav_placeholder')} aria-label={t('admin.demo_steps.do_nav')} />
                        <Input value={d.tip} maxLength={DEMO_STEP_DO_DETAIL_MAX} onChange={(e) => set({ tip: e.target.value })} placeholder={t('admin.demo_steps.do_tip_placeholder')} aria-label={t('admin.demo_steps.do_tip')} />
                      </div>
                    </div>
                    <Button
                      type="button" size="sm" variant="ghost" title={t('admin.demo_steps.remove_line')} aria-label={t('admin.demo_steps.remove_line')}
                      onClick={() => setForm({ ...form, doSteps: form.doSteps.length > 1 ? form.doSteps.filter((_, j) => j !== i) : [{ action: '', nav: '', tip: '' }] })}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )
              })}
              {form.doSteps.length < DEMO_STEP_LIST_MAX && (
                <div>
                  <Button type="button" size="sm" variant="outline" onClick={() => setForm({ ...form, doSteps: [...form.doSteps, { action: '', nav: '', tip: '' }] })}>
                    <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_steps.add_do')}
                  </Button>
                </div>
              )}
            </div>
          </FormSection>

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
