import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CircleDashed, Plus, Save, Trash2, UserRound, X } from 'lucide-react'
import { api } from '../../../lib/api.js'
import {
  DEMO_HINT_MAX, DEMO_QUESTION_MAX, DISCOVERY_OPTIONS_MAX, DISCOVERY_OPTIONS_MIN, DISCOVERY_OPTION_IMPACT_MAX, DISCOVERY_OPTION_LABEL_MAX,
  cleanDiscoveryOptions, discoveryOptionsProblem, type DemoDiscoveryQuestion,
} from '../../../../shared/demoContent.js'
import { FieldLabel } from '../../admin/FormSection.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { HINT } from './planUi.js'

// Plan a Demo → Quick discovery → Add a Question (v1.536.0). Two ways in: pick
// a question someone already added for the picked products and that is still
// waiting for approval, or write a new one (its text and at least two
// answers). A new question is saved under Playbooks → Discovery Questions for
// its product: approved at once for App Admins, Team Admins and Leaders, in
// the User Created group for everyone else. Either way it joins this demo.

export const UNAPPROVED_PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
const BY_PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300'

export function UnapprovedPill() {
  const { t } = useTranslation()
  return <span className={UNAPPROVED_PILL}><CircleDashed className="h-3 w-3" />{t('admin.demo_approval.unapproved')}</span>
}

export function AddedByPill({ name, mine }: { name: string | null | undefined; mine: boolean | undefined }) {
  const { t } = useTranslation()
  if (!name) return null
  return <span className={BY_PILL}><UserRound className="h-3 w-3" />{mine ? t('admin.demo_approval.added_by_you') : t('admin.demo_approval.added_by', { name })}</span>
}

interface AnswerDraft { label: string; impactText: string }
const blankAnswers = (): AnswerDraft[] => [{ label: '', impactText: '' }, { label: '', impactText: '' }]

export function PlanAddQuestion({ teamId, products, available, onAdd, onCreated, onDelete, onClose }: {
  teamId: string
  /** The picked products, in order. */
  products: readonly { id: string; name: string }[]
  /** Questions waiting for approval for the picked products that this demo does not ask yet. */
  available: readonly DemoDiscoveryQuestion[]
  onAdd: (id: string) => void
  onCreated: (question: DemoDiscoveryQuestion) => void
  onDelete: (question: DemoDiscoveryQuestion) => Promise<string | null>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [productId, setProductId] = useState(products[0]?.id ?? '')
  const [question, setQuestion] = useState('')
  const [hint, setHint] = useState('')
  const [answers, setAnswers] = useState<AnswerDraft[]>(blankAnswers)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameOf = new Map(products.map((p) => [p.id, p.name]))
  const cleaned = cleanDiscoveryOptions(answers.map((a) => ({ label: a.label, impactType: 'info' as const, impactText: a.impactText })))
  const problem = discoveryOptionsProblem(cleaned)
  const product = products.some((p) => p.id === productId) ? productId : products[0]?.id ?? ''
  const ready = !!product && question.trim() !== '' && !problem

  const setAnswer = (i: number, patch: Partial<AnswerDraft>) => setAnswers((list) => list.map((a, n) => (n === i ? { ...a, ...patch } : a)))

  async function save() {
    if (!ready || saving) return
    setSaving(true)
    setError(null)
    const res = await api.post<DemoDiscoveryQuestion>('/api/demos/content/discovery-questions', { teamId, productId: product, question: question.trim(), hint: hint.trim(), options: cleaned })
    setSaving(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    onCreated(res.data)
    setQuestion('')
    setHint('')
    setAnswers(blankAnswers())
  }

  async function remove(q: DemoDiscoveryQuestion) {
    setError(null)
    const failed = await onDelete(q)
    if (failed) setError(failed)
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-dashed border-gray-300 p-3 dark:border-gray-600">
      {available.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{t('demos.plan_page.add_question_existing')}</p>
          <p className={HINT}>{t('demos.plan_page.add_question_existing_hint')}</p>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {available.map((q) => (
              <li key={q.id} className="flex items-start gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{q.question}</p>
                  <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{q.options.map((o) => o.label).join(' · ')}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <UnapprovedPill />
                    <AddedByPill name={q.approval?.createdByName} mine={q.approval?.mine} />
                    {products.length > 1 && <span className={BY_PILL}>{nameOf.get(q.productId) ?? ''}</span>}
                  </div>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => onAdd(q.id)}>
                  <Plus className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_question_use')}
                </Button>
                {q.approval?.canDelete && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => void remove(q)} title={t('demos.plan_page.add_question_delete')} aria-label={t('demos.plan_page.add_question_delete')}>
                    <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{t('demos.plan_page.add_question_new')}</p>
        <p className={HINT}>{t('demos.plan_page.add_question_new_hint')}</p>
        {products.length > 1 && (
          <div>
            <FieldLabel required htmlFor="plan-q-product">{t('demos.plan_page.add_question_product')}</FieldLabel>
            <Select id="plan-q-product" className="mt-1" value={product} onChange={(e) => setProductId(e.target.value)}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
        )}
        <div>
          <FieldLabel required htmlFor="plan-q-text">{t('demos.plan_page.add_question_text')}</FieldLabel>
          <Input id="plan-q-text" className="mt-1" value={question} maxLength={DEMO_QUESTION_MAX} onChange={(e) => setQuestion(e.target.value)} />
        </div>
        <div>
          <FieldLabel optional htmlFor="plan-q-hint">{t('demos.plan_page.add_question_hint')}</FieldLabel>
          <Input id="plan-q-hint" className="mt-1" value={hint} maxLength={DEMO_HINT_MAX} onChange={(e) => setHint(e.target.value)} />
        </div>
        <fieldset>
          <legend><FieldLabel required>{t('demos.plan_page.add_question_answers')}</FieldLabel></legend>
          <p className={HINT}>{t('demos.plan_page.add_question_answers_hint', { min: DISCOVERY_OPTIONS_MIN })}</p>
          <div className="mt-1 flex flex-col gap-1.5">
            {answers.map((a, i) => (
              <div key={i} className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_1.4fr_auto]">
                <Input value={a.label} maxLength={DISCOVERY_OPTION_LABEL_MAX} aria-label={t('demos.plan_page.add_question_answer', { n: i + 1 })} placeholder={t('demos.plan_page.add_question_answer', { n: i + 1 })} onChange={(e) => setAnswer(i, { label: e.target.value })} />
                <Input value={a.impactText} maxLength={DISCOVERY_OPTION_IMPACT_MAX} aria-label={t('demos.plan_page.add_question_means')} placeholder={t('demos.plan_page.add_question_means')} onChange={(e) => setAnswer(i, { impactText: e.target.value })} />
                <Button type="button" size="sm" variant="ghost" disabled={answers.length <= DISCOVERY_OPTIONS_MIN} onClick={() => setAnswers((list) => list.filter((_, n) => n !== i))} title={t('demos.plan_page.add_question_answer_remove')} aria-label={t('demos.plan_page.add_question_answer_remove')}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
          {answers.length < DISCOVERY_OPTIONS_MAX && (
            <Button type="button" size="sm" variant="ghost" className="mt-1" onClick={() => setAnswers((list) => [...list, { label: '', impactText: '' }])}>
              <Plus className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_question_answer_add')}
            </Button>
          )}
          {problem === 'duplicate' && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{t('demos.plan_page.add_question_duplicate')}</p>}
        </fieldset>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{t(error)}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={!ready || saving} onClick={() => void save()}>
            <Save className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_question_save')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            <X className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_question_close')}
          </Button>
        </div>
      </div>
    </div>
  )
}
