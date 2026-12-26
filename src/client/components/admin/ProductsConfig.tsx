import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle, Archive, ArchiveRestore, CheckCircle2, CircleSlash, ClipboardCheck, Download, Filter, Package, Pencil, PencilLine,
  Plus, Presentation, Save, Send, Trash2, Undo2, X,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Label } from '../ui/label.js'
import { CardBar, CardBarNote } from '../ui/card-bar.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import { Badge } from '../ui/badge.js'
import { Spinner } from '../ui/spinner.js'
import { Select } from '../ui/select.js'
import { Textarea } from '../ui/textarea.js'
import { SingleSelect } from '../ui/single-select.js'
import { ColorPicker } from '../ui/color-picker.js'
import { DynamicIcon, IconPicker } from '../ui/icon-picker.js'
import { useDemosEnabled } from '../../store/demos.js'
import {
  PRODUCT_CLOSING_QUESTION_MAX, PRODUCT_DEMO_STATUSES, PRODUCT_FAMILY_MAX, PRODUCT_RESONATED_ITEM_MAX,
  PRODUCT_RESONATED_MAX_ITEMS, PRODUCT_TAGLINE_MAX, cleanResonatedOptions, isDemoReviewStale, type ProductDemoStatus,
} from '../../../shared/demos.js'
import { TeamAssignmentPicker } from './TeamAssignmentPicker.js'
import { CriteriaIqProductImport } from './CriteriaIqProductImport.js'
import { PlaybookListCard } from './demoContent/PlaybookCard.js'
import { DemoReadinessTable } from './demoContent/DemoReadinessTable.js'
import { SkillCoverageCard } from './demoContent/SkillCoverageCard.js'

interface Product {
  id: string
  name: string
  space: string | null
  abbreviation: string | null
  isActive: boolean
  teamIds: string[]
  iconDataUrl: string | null
  // Demo fields (src/shared/demos.ts), shown only while Demos is on.
  tagline: string
  family: string | null
  moduleLabel: string | null
  closingQuestion: string
  resonatedOptions: string[]
  icon: string | null
  iconColor: string | null
  demoStatus: ProductDemoStatus
  demoReviewedAt: string | null
}

interface FormState {
  name: string
  space: string
  abbreviation: string
  isActive: boolean
  teamIds: string[]
  iconDataUrl: string | null
  tagline: string
  family: string
  moduleLabel: string
  closingQuestion: string
  // One "What resonated most?" option per line.
  resonatedText: string
  icon: string | null
  iconColor: string | null
  demoStatus: ProductDemoStatus
}

const empty: FormState = {
  name: '', space: '', abbreviation: '', isActive: true, teamIds: [], iconDataUrl: null,
  tagline: '', family: '', moduleLabel: '', closingQuestion: '', resonatedText: '', icon: null, iconColor: null, demoStatus: 'draft',
}

type StatusFilter = 'all' | ProductDemoStatus

// The demo fields of a form as the API takes them. Sent only while Demos is
// on, so saving a product with Demos off never touches them.
function demoPayload(form: FormState) {
  return {
    tagline: form.tagline.trim(),
    family: form.family.trim() || null,
    moduleLabel: form.moduleLabel.trim() || null,
    closingQuestion: form.closingQuestion.trim(),
    resonatedOptions: cleanResonatedOptions(form.resonatedText.split('\n').map((s) => s.slice(0, PRODUCT_RESONATED_ITEM_MAX))).slice(0, PRODUCT_RESONATED_MAX_ITEMS),
    icon: form.icon,
    iconColor: form.iconColor,
    demoStatus: form.demoStatus,
  }
}

const DEMO_STATUS_ICON = { draft: PencilLine, published: CheckCircle2, retired: Archive } as const
const DEMO_STATUS_CLASS: Record<ProductDemoStatus, string> = {
  draft: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  published: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  retired: 'border-gray-200 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400',
}

function DemoStatusPill({ status }: { status: ProductDemoStatus }) {
  const { t } = useTranslation()
  const Icon = DEMO_STATUS_ICON[status]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${DEMO_STATUS_CLASS[status]}`}>
      <Icon className="h-3 w-3" />
      {t(`admin.products.demo_status_${status}`)}
    </span>
  )
}

// A product's picture: its uploaded image, else its icon, else the default.
function ProductGlyph({ p, className }: { p: { iconDataUrl: string | null; icon: string | null; iconColor: string | null }; className: string }) {
  if (p.iconDataUrl) return <img src={p.iconDataUrl} alt="" className={`${className} shrink-0 rounded border border-gray-200 object-contain dark:border-gray-700`} />
  if (p.icon) {
    return (
      <DynamicIcon
        name={p.icon}
        className={`${className} shrink-0 ${p.iconColor ? '' : 'text-indigo-600 dark:text-indigo-400'}`}
        style={p.iconColor ? { color: p.iconColor } : undefined}
      />
    )
  }
  return null
}

export function ProductsConfig() {
  const { t } = useTranslation()
  const demosEnabled = useDemosEnabled()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [rows, setRows] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [createForm, setCreateForm] = useState<FormState>(empty)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<FormState>(empty)

  async function reload() {
    setLoading(true)
    const res = await api.get<Product[]>('/api/playbooks/products/catalog')
    setRows(res.data ?? [])
    setLoading(false)
  }
  useEffect(() => { void reload() }, [])

  // Import from CriteriaIQ: offered once CriteriaIQ is connected, to anyone
  // who can open Playbooks (the page's own key, v1.562.0).
  const [importOpen, setImportOpen] = useState(false)
  const [canImport, setCanImport] = useState(false)
  useEffect(() => {
    let alive = true
    void api.get<{ configured: boolean }>('/api/playbooks/products/criteriaiq-import/status').then((res) => {
      if (alive) setCanImport(!!res.data?.configured)
    })
    return () => { alive = false }
  }, [])

  async function submitCreate() {
    if (!createForm.name.trim()) return
    setSaving('create')
    await api.post('/api/playbooks/products', {
      name: createForm.name.trim(),
      space: createForm.space.trim() || undefined,
      abbreviation: createForm.abbreviation.trim() || undefined,
      isActive: createForm.isActive,
      teamIds: createForm.teamIds,
      iconDataUrl: createForm.iconDataUrl,
      ...(demosEnabled ? demoPayload(createForm) : {}),
    })
    setSaving(null)
    setCreating(false)
    setCreateForm(empty)
    void reload()
  }

  function startEdit(p: Product) {
    setEditingId(p.id)
    setEditForm({
      name: p.name,
      space: p.space ?? '',
      abbreviation: p.abbreviation ?? '',
      isActive: p.isActive,
      teamIds: p.teamIds,
      iconDataUrl: p.iconDataUrl,
      tagline: p.tagline ?? '',
      family: p.family ?? '',
      moduleLabel: p.moduleLabel ?? '',
      closingQuestion: p.closingQuestion ?? '',
      resonatedText: (p.resonatedOptions ?? []).join('\n'),
      icon: p.icon ?? null,
      iconColor: p.iconColor ?? null,
      demoStatus: p.demoStatus ?? 'draft',
    })
  }

  // Publish, unpublish, retire or restore from the list, without opening the form.
  async function setDemoStatus(p: Product, demoStatus: ProductDemoStatus) {
    if (demoStatus === 'retired' && !window.confirm(t('admin.products.demo_retire_confirm', { name: p.name }))) return
    setSaving(p.id)
    await api.patch(`/api/playbooks/products/${p.id}`, { demoStatus })
    setSaving(null)
    void reload()
  }

  async function markReviewed(p: Product) {
    setSaving(p.id)
    await api.patch(`/api/playbooks/products/${p.id}`, { markDemoReviewed: true })
    setSaving(null)
    void reload()
  }

  async function submitEdit() {
    if (!editingId || !editForm.name.trim()) return
    setSaving(editingId)
    await api.patch(`/api/playbooks/products/${editingId}`, {
      name: editForm.name.trim(),
      space: editForm.space.trim() || null,
      abbreviation: editForm.abbreviation.trim() || null,
      isActive: editForm.isActive,
      teamIds: editForm.teamIds,
      iconDataUrl: editForm.iconDataUrl,
      ...(demosEnabled ? demoPayload(editForm) : {}),
    })
    setSaving(null)
    setEditingId(null)
    void reload()
  }

  async function remove(p: Product) {
    if (!window.confirm(t('admin.products.delete_confirm', { name: p.name }))) return
    setSaving(p.id)
    await api.delete(`/api/playbooks/products/${p.id}`)
    setSaving(null)
    void reload()
  }

  if (loading) return <div className="flex justify-center py-8"><Spinner className="h-5 w-5" /></div>

  const visible = demosEnabled && statusFilter !== 'all' ? rows.filter((p) => p.demoStatus === statusFilter) : rows
  const rowGrid = demosEnabled
    ? 'grid grid-cols-1 items-center gap-2 px-3 py-2 md:grid-cols-[1fr_90px_80px_90px_200px_150px] md:gap-3'
    : 'grid grid-cols-[1fr_140px_80px_120px_80px] items-center gap-3 px-3 py-2'
  const iconButton = 'rounded p-1.5 text-gray-400 hover:text-gray-700 disabled:opacity-50 dark:hover:text-gray-200'

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <Package className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span>{rows.length} {t('admin.products.count')}</span>
        </p>
        <div className="flex items-center gap-2">
          {demosEnabled && (
            <SingleSelect
              label={t('admin.products.demo_status_filter')}
              labelIcon={Filter}
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as StatusFilter)}
              options={[
                { value: 'all', label: t('admin.products.demo_status_all') },
                ...PRODUCT_DEMO_STATUSES.map((s) => ({ value: s, label: t(`admin.products.demo_status_${s}`) })),
              ]}
            />
          )}
          {canImport && (
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
              <Download className="h-4 w-4" />
              {t('admin.products.import.open')}
            </Button>
          )}
          {!creating && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" />
              {t('admin.products.add')}
            </Button>
          )}
        </div>
      </div>
      <CriteriaIqProductImport open={importOpen} onClose={() => setImportOpen(false)} onImported={() => void reload()} />
      {/* v1.591.0: what each product's demos have to draw on, read again after every change to the list. */}
      {demosEnabled && <DemoReadinessTable refreshKey={rows} />}
      {demosEnabled && <SkillCoverageCard />}
      {demosEnabled && (
        <p className="flex items-start gap-2 text-xs text-gray-500 dark:text-gray-400">
          <Presentation className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span>{t('admin.products.demo_intro')}</span>
        </p>
      )}

      {creating && (
        <ProductForm
          title={t('admin.products.add')}
          form={createForm}
          setForm={setCreateForm}
          onSubmit={submitCreate}
          onCancel={() => { setCreating(false); setCreateForm(empty) }}
          saving={saving === 'create'}
          demosEnabled={demosEnabled}
        />
      )}

      <PlaybookListCard section="products" count={visible.length} flush>
        <div className="flex flex-col gap-1">
          {visible.map((p) => editingId === p.id ? (
            <ProductForm
              key={p.id}
              title={t('common.edit')}
              form={editForm}
              setForm={setEditForm}
              onSubmit={submitEdit}
              onCancel={() => setEditingId(null)}
              saving={saving === p.id}
              demosEnabled={demosEnabled}
            />
          ) : (
            <div key={p.id} className={rowGrid}>
              <div className="flex min-w-0 items-center gap-2">
                <ProductGlyph p={demosEnabled ? p : { ...p, icon: null }} className="h-6 w-6" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{p.name}</p>
                  {demosEnabled && (p.family || p.moduleLabel) && (
                    <p className="truncate text-[11px] text-gray-600 dark:text-gray-300">{[p.family, p.moduleLabel].filter(Boolean).join(' · ')}</p>
                  )}
                  {p.space && <p className="truncate text-[11px] text-gray-500 dark:text-gray-400">{p.space}</p>}
                </div>
              </div>
              <span className="text-xs text-gray-600 dark:text-gray-300">{p.abbreviation ?? '—'}</span>
              <Badge variant={p.isActive ? 'success' : 'outline'} className="inline-flex w-fit items-center gap-1">
                {p.isActive ? <CheckCircle2 className="h-3 w-3" /> : <CircleSlash className="h-3 w-3" />}
                {p.isActive ? t('admin.picklist.active') : t('admin.picklist.inactive')}
              </Badge>
              <span className="text-xs text-gray-500 dark:text-gray-400">{p.teamIds.length} {t('admin.products.teams')}</span>
              {demosEnabled && (
                <div className="flex flex-col items-start gap-1">
                  <DemoStatusPill status={p.demoStatus} />
                  {p.demoStatus !== 'retired' && (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] ${isDemoReviewStale(p.demoReviewedAt) ? 'text-amber-700 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'}`}
                      title={t('admin.products.demo_review_hint')}
                    >
                      {isDemoReviewStale(p.demoReviewedAt) ? <AlertTriangle className="h-3 w-3" /> : <ClipboardCheck className="h-3 w-3" />}
                      {p.demoReviewedAt
                        ? t('admin.products.demo_reviewed_on', { date: new Date(p.demoReviewedAt).toLocaleDateString() })
                        : t('admin.products.demo_never_reviewed')}
                    </span>
                  )}
                </div>
              )}
              <div className="flex items-center gap-1 md:justify-end">
                {demosEnabled && p.demoStatus === 'draft' && (
                  <button onClick={() => { void setDemoStatus(p, 'published') }} disabled={saving === p.id} className={`${iconButton} hover:text-emerald-600 dark:hover:text-emerald-400`} title={t('admin.products.demo_publish')} aria-label={t('admin.products.demo_publish')}><Send className="h-3.5 w-3.5" /></button>
                )}
                {demosEnabled && p.demoStatus === 'published' && (
                  <button onClick={() => { void setDemoStatus(p, 'draft') }} disabled={saving === p.id} className={iconButton} title={t('admin.products.demo_unpublish')} aria-label={t('admin.products.demo_unpublish')}><Undo2 className="h-3.5 w-3.5" /></button>
                )}
                {demosEnabled && p.demoStatus !== 'retired' && (
                  <button onClick={() => { void setDemoStatus(p, 'retired') }} disabled={saving === p.id} className={iconButton} title={t('admin.products.demo_retire')} aria-label={t('admin.products.demo_retire')}><Archive className="h-3.5 w-3.5" /></button>
                )}
                {demosEnabled && p.demoStatus === 'retired' && (
                  <button onClick={() => { void setDemoStatus(p, 'draft') }} disabled={saving === p.id} className={iconButton} title={t('admin.products.demo_restore')} aria-label={t('admin.products.demo_restore')}><ArchiveRestore className="h-3.5 w-3.5" /></button>
                )}
                {demosEnabled && p.demoStatus !== 'retired' && (
                  <button onClick={() => { void markReviewed(p) }} disabled={saving === p.id} className={`${iconButton} hover:text-indigo-600 dark:hover:text-indigo-400`} title={t('admin.products.demo_mark_reviewed')} aria-label={t('admin.products.demo_mark_reviewed')}><ClipboardCheck className="h-3.5 w-3.5" /></button>
                )}
                <button onClick={() => startEdit(p)} className={iconButton} title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="h-3.5 w-3.5" /></button>
                <button onClick={() => remove(p)} disabled={saving === p.id} className="rounded p-1.5 text-gray-400 hover:text-red-600 disabled:opacity-50 dark:hover:text-red-400" title={t('common.delete')} aria-label={t('common.delete')}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
          {rows.length === 0 && !creating && (
            <p className="py-6 text-center text-sm text-gray-400 dark:text-gray-500">{t('admin.products.empty')}</p>
          )}
          {rows.length > 0 && visible.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-400 dark:text-gray-500">{t('admin.products.demo_filter_empty')}</p>
          )}
        </div>
      </PlaybookListCard>
    </div>
  )
}

function ProductForm({
  title, form, setForm, onSubmit, onCancel, saving, demosEnabled,
}: {
  title: string
  form: FormState
  setForm: (next: FormState) => void
  onSubmit: () => void
  onCancel: () => void
  saving: boolean
  demosEnabled: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800">
      <CardBar>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Package className={`h-4 w-4 shrink-0 ${THEME_ICON_CLASS}`} />{title}
        </h3>
        <button type="button" onClick={onCancel} title={t('common.cancel')} aria-label={t('common.cancel')} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
          <X className="h-4 w-4" />
        </button>
      </CardBar>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1">
          <Label>{t('admin.products.name')}</Label>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
        </div>
        <div className="flex flex-col gap-1">
          <Label>{t('admin.products.space')}</Label>
          <Input value={form.space} onChange={(e) => setForm({ ...form, space: e.target.value })} placeholder={t('admin.products.space_placeholder')} />
        </div>
        <div className="flex flex-col gap-1">
          <Label>{t('admin.products.abbreviation')}</Label>
          <Input value={form.abbreviation} onChange={(e) => setForm({ ...form, abbreviation: e.target.value })} placeholder={t('admin.products.abbreviation_placeholder')} />
        </div>
      </div>
      <div className="mt-3">
        <TeamAssignmentPicker selectedIds={form.teamIds} onChange={(ids) => setForm({ ...form, teamIds: ids })} />
      </div>
      <div className="mt-3 flex flex-col gap-1">
        <Label>{t('admin.products.icon_label')}</Label>
        <ProductIconUpload
          value={form.iconDataUrl}
          onChange={(next) => setForm({ ...form, iconDataUrl: next })}
        />
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs">
        <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="h-4 w-4" />
        <span>{t('admin.products.active')}</span>
      </label>
      {demosEnabled && (
        <div className="mt-4 rounded-lg border border-indigo-200 bg-white p-3 dark:border-indigo-900 dark:bg-gray-900">
          <CardBar pad="sm" className="justify-start gap-2">
            <Presentation className={`h-4 w-4 ${THEME_ICON_CLASS}`} />
            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.products.demo_section')}</h4>
          </CardBar>
          <CardBarNote>{t('admin.products.demo_section_hint')}</CardBarNote>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="flex flex-col gap-1">
              <Label>{t('admin.products.demo_status')}</Label>
              <Select value={form.demoStatus} onChange={(e) => setForm({ ...form, demoStatus: e.target.value as ProductDemoStatus })}>
                {PRODUCT_DEMO_STATUSES.map((s) => <option key={s} value={s}>{t(`admin.products.demo_status_${s}`)}</option>)}
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label>{t('admin.products.family')}</Label>
              <Input value={form.family} maxLength={PRODUCT_FAMILY_MAX} onChange={(e) => setForm({ ...form, family: e.target.value })} placeholder={t('admin.products.family_placeholder')} />
            </div>
            <div className="flex flex-col gap-1">
              <Label>{t('admin.products.module_label')}</Label>
              <Input value={form.moduleLabel} maxLength={PRODUCT_FAMILY_MAX} onChange={(e) => setForm({ ...form, moduleLabel: e.target.value })} placeholder={t('admin.products.module_label_placeholder')} />
            </div>
          </div>
          <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.products.family_hint')}</p>
          <div className="mt-3 flex flex-col gap-1">
            <Label>{t('admin.products.tagline')}</Label>
            <Input value={form.tagline} maxLength={PRODUCT_TAGLINE_MAX} onChange={(e) => setForm({ ...form, tagline: e.target.value })} placeholder={t('admin.products.tagline_placeholder')} />
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label>{t('admin.products.closing_question')}</Label>
              <Textarea rows={4} value={form.closingQuestion} maxLength={PRODUCT_CLOSING_QUESTION_MAX} onChange={(e) => setForm({ ...form, closingQuestion: e.target.value })} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.products.closing_question_hint')}</p>
            </div>
            <div className="flex flex-col gap-1">
              <Label>{t('admin.products.resonated_options')}</Label>
              <Textarea rows={4} value={form.resonatedText} onChange={(e) => setForm({ ...form, resonatedText: e.target.value })} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.products.resonated_options_hint')}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-6">
            <div className="flex flex-col gap-1">
              <Label>{t('admin.products.demo_icon')}</Label>
              <div className="flex items-center gap-2">
                <IconPicker value={form.icon} onChange={(icon) => setForm({ ...form, icon })} />
                <ProductGlyph p={{ iconDataUrl: null, icon: form.icon, iconColor: form.iconColor }} className="h-5 w-5" />
              </div>
            </div>
            <ColorPicker
              label={t('admin.products.demo_icon_color')}
              value={form.iconColor}
              onChange={(next) => setForm({ ...form, iconColor: next })}
              onReset={() => setForm({ ...form, iconColor: null })}
            />
          </div>
          <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.products.demo_icon_hint')}</p>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={onSubmit} disabled={saving || !form.name.trim()}>
          {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
          {t('common.save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}><X className="mr-1 h-3.5 w-3.5" />{t('common.cancel')}</Button>
      </div>
    </div>
  )
}

// v1.93.0: PNG / SVG / BMP up to 1 MB. Client-side type + size check —
// server re-validates on save. Data URL stored inline in `products.icon_data_url`.
function ProductIconUpload({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const { t } = useTranslation()
  const [err, setErr] = useState<string | null>(null)
  const ALLOWED = new Set(['image/png', 'image/svg+xml', 'image/bmp', 'image/x-ms-bmp'])
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setErr(null)
    if (!ALLOWED.has(f.type)) { setErr(t('admin.products.icon_bad_type')); return }
    if (f.size > 1024 * 1024) { setErr(t('admin.products.icon_too_large')); return }
    const reader = new FileReader()
    reader.onload = () => { if (typeof reader.result === 'string') onChange(reader.result) }
    reader.readAsDataURL(f)
  }
  return (
    <div className="flex items-center gap-3">
      {value ? (
        <img src={value} alt="" className="h-10 w-10 rounded object-contain border border-gray-200 dark:border-gray-700" />
      ) : (
        <div className="flex h-10 w-10 items-center justify-center rounded border border-dashed border-gray-300 text-gray-400 dark:border-gray-700">
          <Package className="h-5 w-5" />
        </div>
      )}
      <input type="file" accept="image/png,image/svg+xml,image/bmp" onChange={pick} className="text-xs" />
      {value && (
        <button type="button" onClick={() => onChange(null)} className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline dark:text-red-400">
          <X className="h-3 w-3" />
          {t('admin.products.icon_remove')}
        </button>
      )}
      {err && <span className="text-xs text-red-600 dark:text-red-400">{err}</span>}
    </div>
  )
}
