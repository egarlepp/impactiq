import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, Globe, KeyRound, LifeBuoy, Package, Pencil, Plus, Save, Search, Trash2, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import { SingleSelect } from '../ui/single-select.js'
import {
  DEMO_QUESTION_MAX, RESCUE_ANSWERS_MAX, RESCUE_ANSWER_MAX, RESCUE_KEYWORDS_MAX, RESCUE_KEYWORD_MAX, parseRescueKeywords,
  type DemoRescueAnswer,
} from '../../../shared/demoContent.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL, PILL } from './demoContent/ProductContentShell.js'
import type { ProductOption } from './demoContent/useProductContent.js'

// Admin → Demo Content → Rescue Me Answers (docs/demos.md, phase 2). Ready
// answers to questions that come up mid-demo. A presenter types the question
// and the best keyword matches are offered; each answer is for every product
// or for the products picked here.

const ALL = 'all'
const NONE = 'none'
const WARN_PILL = `${PILL} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`

interface AnswerForm {
  question: string
  answer: string
  keywords: string
  allProducts: boolean
  productIds: string[]
}

export function DemoRescueConfig() {
  const { t } = useTranslation()
  const [products, setProducts] = useState<ProductOption[]>([])
  const [answers, setAnswers] = useState<DemoRescueAnswer[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [filter, setFilter] = useState(ALL)
  const [search, setSearch] = useState('')
  // null = closed, 'new' = adding, otherwise the answer being edited.
  const [editing, setEditing] = useState<'new' | DemoRescueAnswer | null>(null)
  const [form, setForm] = useState<AnswerForm>({ question: '', answer: '', keywords: '', allProducts: true, productIds: [] })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/admin/products'),
      api.get<DemoRescueAnswer[]>('/api/admin/demo-rescue-answers'),
    ]).then(([list, rows]) => {
      if (cancelled) return
      if (!list.data || !rows.data) setError(list.error ?? rows.error)
      setProducts([...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)))
      setAnswers(rows.data ?? [])
    })
    return () => { cancelled = true }
  }, [])

  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products])
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (answers ?? []).filter((a) => {
      if (filter === NONE ? a.allProducts || a.productIds.length > 0 : filter !== ALL && !a.allProducts && !a.productIds.includes(filter)) return false
      return !q || a.question.toLowerCase().includes(q) || a.answer.toLowerCase().includes(q) || a.keywords.some((k) => k.includes(q))
    })
  }, [answers, filter, search])
  const orphans = (answers ?? []).filter((a) => !a.allProducts && a.productIds.length === 0).length

  function open(item: 'new' | DemoRescueAnswer) {
    setForm(item === 'new'
      ? { question: '', answer: '', keywords: '', allProducts: true, productIds: [] }
      : { question: item.question, answer: item.answer, keywords: item.keywords.join(', '), allProducts: item.allProducts, productIds: item.productIds })
    setFormError(null)
    setEditing(item)
  }

  const keywords = parseRescueKeywords(form.keywords)
  const keywordProblem = keywords.length > RESCUE_KEYWORDS_MAX || keywords.some((k) => k.length > RESCUE_KEYWORD_MAX)
  const missing = [
    ...(form.question.trim() ? [] : [t('admin.demo_rescue.field_question')]),
    ...(form.answer.trim() ? [] : [t('admin.demo_rescue.field_answer')]),
    ...(form.allProducts || form.productIds.length > 0 ? [] : [t('admin.demo_rescue.field_products')]),
  ]

  async function save() {
    if (!editing || !answers || missing.length > 0 || keywordProblem) return
    setSaving(true)
    setFormError(null)
    const scope = { allProducts: form.allProducts, productIds: form.allProducts ? [] : form.productIds }
    const body = { question: form.question.trim(), answer: form.answer.trim(), keywords }
    const res = editing === 'new'
      ? await api.post<DemoRescueAnswer>('/api/admin/demo-rescue-answers', { ...body, ...scope })
      : await api.patch<DemoRescueAnswer>(`/api/admin/demo-rescue-answers/${editing.id}`, { ...body, scope })
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    const next = editing === 'new' ? [...answers, saved] : answers.map((a) => (a.id === saved.id ? saved : a))
    setAnswers(next.sort((a, b) => a.question.toLowerCase().localeCompare(b.question.toLowerCase())))
    setEditing(null)
  }

  async function remove(item: DemoRescueAnswer) {
    if (!answers || !window.confirm(t('admin.demo_rescue.delete_confirm', { question: item.question }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/admin/demo-rescue-answers/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setAnswers(answers.filter((a) => a.id !== item.id))
  }

  const header = (
    <>
      <div className="mb-2 flex items-center gap-2">
        <LifeBuoy className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_rescue.title')}</h2>
      </div>
      <p className="mb-3 max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('admin.demo_rescue.description')}</p>
    </>
  )

  if (!answers) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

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
            { value: ALL, label: t('admin.demo_rescue.filter_all') },
            ...products.map((p) => ({ value: p.id, label: p.name })),
            ...(orphans > 0 ? [{ value: NONE, label: t('admin.demo_rescue.filter_none', { count: orphans }) }] : []),
          ]}
        />
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
          <Input className="h-8 w-56 pl-7 text-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('admin.demo_rescue.search_placeholder')} aria-label={t('admin.demo_rescue.search_placeholder')} />
        </div>
        <span className={MUTED_PILL}><LifeBuoy className="h-3 w-3" />{t('admin.demo_rescue.count', { shown: shown.length, total: answers.length })}</span>
        <div className="ml-auto">
          <Button size="sm" onClick={() => open('new')} disabled={answers.length >= RESCUE_ANSWERS_MAX}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_rescue.add')}
          </Button>
        </div>
      </div>

      {orphans > 0 && (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('admin.demo_rescue.orphan_warning', { count: orphans })}</span>
        </div>
      )}

      {answers.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <LifeBuoy className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_rescue.empty')}</p>
          <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_rescue.empty_hint')}</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">{t('admin.demo_rescue.no_match')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 sm:flex-nowrap dark:border-gray-700 dark:bg-gray-900">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{item.question}</p>
                <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs text-gray-600 dark:text-gray-300">{item.answer}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {item.allProducts
                    ? <span className={MUTED_PILL}><Globe className="h-3 w-3" />{t('admin.demo_rescue.every_product')}</span>
                    : item.productIds.length === 0
                      ? <span className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('admin.demo_rescue.no_product')}</span>
                      : item.productIds.map((id) => <span key={id} className={MUTED_PILL}><Package className="h-3 w-3" />{productName.get(id) ?? id}</span>)}
                  {item.keywords.length === 0
                    ? <span className={WARN_PILL} title={t('admin.demo_rescue.no_keywords_hint')}><KeyRound className="h-3 w-3" />{t('admin.demo_rescue.no_keywords')}</span>
                    : <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400"><KeyRound className="h-3 w-3" />{item.keywords.join(', ')}</span>}
                </div>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                {busyId === item.id && <Spinner className="h-3.5 w-3.5" />}
                <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => open(item)} title={t('common.edit')} aria-label={t('common.edit')}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => { void remove(item) }} title={t('common.delete')} aria-label={t('common.delete')}>
                  <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_rescue.add_title') : t('admin.demo_rescue.edit_title')}
        titleIcon={LifeBuoy}
        className="max-w-2xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-rescue-question">{t('admin.demo_rescue.field_question')}</FieldLabel>
            <Input id="demo-rescue-question" value={form.question} maxLength={DEMO_QUESTION_MAX} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder={t('admin.demo_rescue.field_question_placeholder')} />
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-rescue-answer">{t('admin.demo_rescue.field_answer')}</FieldLabel>
            <Textarea id="demo-rescue-answer" rows={6} value={form.answer} maxLength={RESCUE_ANSWER_MAX} onChange={(e) => setForm({ ...form, answer: e.target.value })} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_rescue.field_answer_hint')}</p>
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel optional htmlFor="demo-rescue-keywords">{t('admin.demo_rescue.field_keywords')}</FieldLabel>
            <Input id="demo-rescue-keywords" value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} placeholder={t('admin.demo_rescue.field_keywords_placeholder')} />
            <p className={`text-[11px] ${keywordProblem ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
              {t('admin.demo_rescue.field_keywords_hint', { max: RESCUE_KEYWORDS_MAX, length: RESCUE_KEYWORD_MAX })}
            </p>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1"><FieldLabel required>{t('admin.demo_rescue.field_products')}</FieldLabel></legend>
            <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input type="radio" name="demo-rescue-scope" className="h-4 w-4 border-gray-300 dark:border-gray-600" checked={form.allProducts} onChange={() => setForm({ ...form, allProducts: true })} />
              {t('admin.demo_rescue.scope_all')}
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input type="radio" name="demo-rescue-scope" className="h-4 w-4 border-gray-300 dark:border-gray-600" checked={!form.allProducts} onChange={() => setForm({ ...form, allProducts: false })} />
              {t('admin.demo_rescue.scope_some')}
            </label>
            {!form.allProducts && (
              <div className="ml-6 grid grid-cols-1 gap-1 sm:grid-cols-2">
                {products.length === 0 && <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_rescue.no_products')}</p>}
                {products.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                    <input
                      type="checkbox" className="h-4 w-4 rounded border-gray-300 dark:border-gray-600" checked={form.productIds.includes(p.id)}
                      onChange={(e) => setForm({ ...form, productIds: e.target.checked ? [...form.productIds, p.id] : form.productIds.filter((id) => id !== p.id) })}
                    />
                    {p.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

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
            <Button type="submit" size="sm" disabled={saving || missing.length > 0 || keywordProblem}>
              {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {t('common.save')}
            </Button>
          </FormSaveBar>
        </form>
      </Dialog>
    </section>
  )
}
