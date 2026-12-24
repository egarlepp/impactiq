import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowDown, ArrowUp, HeartHandshake, ListTodo, Package, Pencil, Plus, Rocket, RotateCcw, Save, Target, Trash2, X } from 'lucide-react'
import type { ComponentType } from 'react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { ApprovalButton, ApprovalPills, ApprovedHeading, UserCreatedGroup, canDelete, canEdit, saveApproval, splitApproved } from './demoContent/ContentApproval.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { SingleSelect } from '../ui/single-select.js'
import { ColorPicker } from '../ui/color-picker.js'
import { IconPicker } from '../ui/icon-picker.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL } from './demoContent/ProductContentShell.js'
import { ProductScopeField, ProductScopePills, scopeIsSet, type ProductScope } from './demoContent/ProductScopeField.js'
import type { ProductOption } from './demoContent/useProductContent.js'
import { PlaybookIntro } from './demoContent/PlaybookIntro.js'
import { ReviewChoiceGlyph } from '../demos/ReviewChoiceGlyph.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import {
  REVIEW_CHOICE_LABEL_MAX, REVIEW_CHOICE_SUGGESTED_WORDS, REVIEW_CHOICES_MAX, categoriesFor, reviewChoiceText, wordCount,
  type DemoReviewChoice, type ReviewChoiceCategory, type ReviewChoiceKind,
} from '../../../shared/demoReviewChoices.js'

// Playbooks → After The Demo (v1.580.0, src/shared/demoReviewChoices.ts). What Came of It shows
// three lists (Technical Assessment, Technical Sentiment, Next Steps) and Follow-Ups one; this
// component draws whichever `kinds` it is given, one card each, with the product filter on top.
// Each item has an icon and color, a product scope and the approval rule pains use; Assessment
// and Sentiment items also pick what they count as for the Demos dashboard. Base items read
// from the locale files until renamed; Reset name brings that text back.

const ALL = 'all'
const NONE = 'none'

const KIND_ICON: Record<ReviewChoiceKind, ComponentType<{ className?: string }>> = {
  assessment: Target,
  sentiment: HeartHandshake,
  next_step: Rocket,
  follow_up: ListTodo,
}

interface Draft {
  label: string
  icon: string | null
  iconColor: string | null
  category: ReviewChoiceCategory | null
  scope: ProductScope
}

export function DemoReviewChoicesConfig({ kinds }: { kinds: ReviewChoiceKind[] }) {
  const { t } = useTranslation()
  const [products, setProducts] = useState<ProductOption[]>([])
  const [items, setItems] = useState<DemoReviewChoice[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [filter, setFilter] = useState(ALL)
  // null = closed; otherwise the kind being added to, or the item being edited.
  const [editing, setEditing] = useState<{ kind: ReviewChoiceKind; item: DemoReviewChoice | null } | null>(null)
  const [draft, setDraft] = useState<Draft>({ label: '', icon: null, iconColor: null, category: null, scope: { allProducts: true, productIds: [] } })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<DemoReviewChoice[]>('/api/playbooks/demo-review-choices'),
    ]).then(([list, rows]) => {
      if (cancelled) return
      if (!list.data || !rows.data) setError(list.error ?? rows.error)
      setProducts([...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)))
      setItems(rows.data ?? [])
    })
    return () => { cancelled = true }
  }, [])

  const text = (item: Pick<DemoReviewChoice, 'key' | 'label'>) => reviewChoiceText(item, (key) => t(key))
  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products])
  const matches = (p: DemoReviewChoice) => (filter === NONE ? !scopeIsSet(p) : filter === ALL || p.allProducts || p.productIds.includes(filter))
  const mine = (items ?? []).filter((i) => kinds.includes(i.kind))
  const orphans = mine.filter((p) => !scopeIsSet(p)).length

  function open(kind: ReviewChoiceKind, item: DemoReviewChoice | null) {
    const fresh = filter === ALL || filter === NONE
    setDraft(item
      ? { label: text(item), icon: item.icon, iconColor: item.iconColor, category: item.category, scope: { allProducts: item.allProducts, productIds: item.productIds } }
      : { label: '', icon: null, iconColor: null, category: categoriesFor(kind)[0] ?? null, scope: { allProducts: fresh, productIds: fresh ? [] : [filter] } })
    setFormError(null)
    setEditing({ kind, item })
  }

  const words = wordCount(draft.label)
  const missing = [
    ...(draft.label.trim() ? [] : [t('admin.demo_review_choices.field_label')]),
    ...(scopeIsSet(draft.scope) ? [] : [t('admin.demo_rescue.field_products')]),
  ]

  async function save(resetName = false) {
    if (!editing || !items || (!resetName && missing.length > 0)) return
    setSaving(true)
    setFormError(null)
    const scope = { allProducts: draft.scope.allProducts, productIds: draft.scope.allProducts ? [] : draft.scope.productIds }
    const { item, kind } = editing
    // A base item keeps reading from the locale files while its text is unchanged.
    const unchangedBase = item?.key && !item.label && draft.label.trim() === text(item)
    const label = resetName || unchangedBase ? null : draft.label.trim()
    const res = item
      ? await api.patch<DemoReviewChoice>(`/api/playbooks/demo-review-choices/${item.id}`, { label, icon: draft.icon, iconColor: draft.iconColor, category: draft.category, scope })
      : await api.post<DemoReviewChoice>('/api/playbooks/demo-review-choices', { kind, label: draft.label.trim(), icon: draft.icon, iconColor: draft.iconColor, category: draft.category, ...scope })
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    setItems(item ? items.map((p) => (p.id === saved.id ? saved : p)) : [...items, saved])
    setEditing(null)
  }

  async function remove(item: DemoReviewChoice) {
    if (!items || !window.confirm(t('admin.demo_review_choices.delete_confirm', { label: text(item) }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-review-choices/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setItems(items.filter((p) => p.id !== item.id))
  }

  async function approve(item: DemoReviewChoice, approved: boolean) {
    if (!items) return
    setBusyId(item.id)
    setError(null)
    const result = await saveApproval('review_choices', item.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setItems(items.map((x) => (x.id === item.id ? { ...x, approval: result } : x)))
  }

  async function move(kind: ReviewChoiceKind, item: DemoReviewChoice, step: -1 | 1) {
    if (!items) return
    const list = items.filter((i) => i.kind === kind)
    const at = list.findIndex((i) => i.id === item.id)
    const to = at + step
    if (at < 0 || to < 0 || to >= list.length) return
    const ids = list.map((i) => i.id)
    ;[ids[at], ids[to]] = [ids[to]!, ids[at]!]
    setBusyId(item.id)
    setError(null)
    const res = await api.put<DemoReviewChoice[]>('/api/playbooks/demo-review-choices/order', { kind, ids })
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setItems([...items.filter((i) => i.kind !== kind), ...res.data])
  }

  const row = (kind: ReviewChoiceKind, list: DemoReviewChoice[]) => (item: DemoReviewChoice, index: number) => (
    <li key={item.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
      <ReviewChoiceGlyph item={item} />
      <span className="min-w-0 text-sm font-medium text-gray-900 dark:text-gray-100">{text(item)}</span>
      {item.category && <span className={MUTED_PILL}>{t(`demos.review_category.${item.category}`)}</span>}
      <span className="flex flex-wrap items-center gap-1.5"><ProductScopePills value={item} productName={productName} /><ApprovalPills item={item} /></span>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {busyId === item.id && <Spinner className="h-3.5 w-3.5" />}
        <ApprovalButton item={item} disabled={busyId !== null} onChange={(next) => { void approve(item, next) }} />
        {filter === ALL && item.approval.approved && (
          <>
            <Button size="sm" variant="ghost" disabled={busyId !== null || index === 0} onClick={() => { void move(kind, item, -1) }} title={t('admin.demo_review_choices.move_up')} aria-label={t('admin.demo_review_choices.move_up')}>
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="ghost" disabled={busyId !== null || index === list.length - 1} onClick={() => { void move(kind, item, 1) }} title={t('admin.demo_review_choices.move_down')} aria-label={t('admin.demo_review_choices.move_down')}>
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
          </>
        )}
        {canEdit(item) && (
          <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => open(kind, item)} title={t('common.edit')} aria-label={t('common.edit')}>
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

  const intro = <PlaybookIntro>{t(kinds.includes('follow_up') ? 'admin.demo_review_choices.follow_ups_description' : 'admin.demo_review_choices.description')}</PlaybookIntro>

  if (!items) return <section>{intro}<div className="flex justify-center p-6"><Spinner /></div></section>

  const editingKind = editing?.kind
  const categories = editingKind ? categoriesFor(editingKind) : []
  const KindIcon = editingKind ? KIND_ICON[editingKind] : Target

  return (
    <section>
      {intro}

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
            { value: ALL, label: t('admin.demo_review_choices.filter_all') },
            ...products.map((p) => ({ value: p.id, label: p.name })),
            ...(orphans > 0 ? [{ value: NONE, label: t('admin.demo_rescue.filter_none', { count: orphans }) }] : []),
          ]}
        />
      </div>

      <div className="flex flex-col gap-4">
        {kinds.map((kind) => {
          const all = mine.filter((i) => i.kind === kind)
          const shown = all.filter(matches)
          const { approved, userCreated } = splitApproved(shown)
          const Icon = KIND_ICON[kind]
          return (
            <div key={kind} className="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
              <CardBar pad="sm" className="mb-2 justify-start gap-2">
                <Icon className={`h-4 w-4 ${THEME_ICON_CLASS}`} />
                <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t(`admin.demo_review_choices.kind.${kind}`)}</h3>
                <span className={MUTED_PILL}><Icon className="h-3 w-3" />{t('admin.demo_rescue.count', { shown: shown.length, total: all.length })}</span>
                <div className="ml-auto">
                  <Button size="sm" onClick={() => open(kind, null)} disabled={all.length >= REVIEW_CHOICES_MAX}>
                    <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_review_choices.add')}
                  </Button>
                </div>
              </CardBar>
              <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">{t(`admin.demo_review_choices.kind_hint.${kind}`)}</p>
              {shown.length === 0 ? (
                <p className="rounded-md border border-dashed border-gray-300 p-4 text-center text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  {all.length === 0 ? t('admin.demo_review_choices.empty') : t('admin.demo_review_choices.no_match')}
                </p>
              ) : (
                <>
                  {userCreated.length > 0 && <ApprovedHeading count={approved.length} />}
                  {approved.length > 0 && (
                    <ul className="divide-y divide-gray-100 rounded-md border border-gray-200 dark:divide-gray-800 dark:border-gray-700">{approved.map(row(kind, approved))}</ul>
                  )}
                  <UserCreatedGroup key={filter} count={userCreated.length}>
                    <ul className="divide-y divide-gray-100 rounded-md border border-gray-200 dark:divide-gray-800 dark:border-gray-700">{userCreated.map(row(kind, userCreated))}</ul>
                  </UserCreatedGroup>
                </>
              )}
            </div>
          )
        })}
      </div>

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing && editingKind
          ? t(editing.item ? 'admin.demo_review_choices.edit_title' : 'admin.demo_review_choices.add_title', { list: t(`admin.demo_review_choices.kind.${editingKind}`) })
          : ''}
        titleIcon={KindIcon}
        className="max-w-xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="review-choice-label">{t('admin.demo_review_choices.field_label')}</FieldLabel>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-gray-200 dark:border-gray-700">
                <ReviewChoiceGlyph item={{ icon: draft.icon, iconColor: draft.iconColor }} />
              </span>
              <Input id="review-choice-label" value={draft.label} maxLength={REVIEW_CHOICE_LABEL_MAX} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            </div>
            <p className={`text-[11px] ${words > REVIEW_CHOICE_SUGGESTED_WORDS ? 'text-amber-700 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'}`}>
              {t('admin.demo_review_choices.word_count', { count: words, max: REVIEW_CHOICE_SUGGESTED_WORDS })}
            </p>
            {editing?.item?.key && editing.item.label && (
              <button type="button" className="inline-flex w-fit items-center gap-1 text-[11px] text-gray-600 underline hover:text-gray-900 dark:text-gray-300 dark:hover:text-gray-100" disabled={saving} onClick={() => { void save(true) }}>
                <RotateCcw className="h-3 w-3" />{t('admin.demo_review_choices.reset_name')}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1">
              <FieldLabel>{t('admin.demo_review_choices.field_icon')}</FieldLabel>
              <IconPicker value={draft.icon} onChange={(icon) => setDraft({ ...draft, icon })} />
            </div>
            <ColorPicker
              label={t('admin.demo_review_choices.field_color')}
              value={draft.iconColor}
              onChange={(next) => setDraft({ ...draft, iconColor: next })}
              onReset={() => setDraft({ ...draft, iconColor: null })}
            />
          </div>
          {categories.length > 0 && (
            <div className="flex flex-col gap-1">
              <FieldLabel required>{t('admin.demo_review_choices.field_category')}</FieldLabel>
              <div role="radiogroup" className="inline-flex w-fit overflow-hidden rounded-md border border-gray-300 dark:border-gray-600">
                {categories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={draft.category === c}
                    onClick={() => setDraft({ ...draft, category: c })}
                    className={draft.category === c
                      ? 'bg-gray-900 px-3 py-1 text-xs font-medium text-white dark:bg-gray-100 dark:text-gray-900'
                      : 'bg-white px-3 py-1 text-xs text-gray-700 hover:bg-gray-50 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800'}
                  >
                    {t(`demos.review_category.${c}`)}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_review_choices.field_category_hint')}</p>
            </div>
          )}
          <ProductScopeField name="review-choice-scope" value={draft.scope} products={products} onChange={(scope) => setDraft({ ...draft, scope })} />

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
