import { useEffect, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, BookOpenText, Gem, Goal, MessagesSquare, Save, Target, X, type LucideIcon } from 'lucide-react'
import { api } from '../../../lib/api.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { Input } from '../../ui/input.js'
import { MultiSelect } from '../../ui/multi-select.js'
import { Spinner } from '../../ui/spinner.js'
import { Textarea } from '../../ui/textarea.js'
import { EXPECTED_OUTCOME_KEYS } from '../../../../shared/demoRecord.js'
import {
  USE_CASE_GOAL_MAX, USE_CASE_PICKS_MAX, USE_CASE_SIGNAL_MAX, USE_CASE_TITLE_MAX, type DemoUseCase,
} from '../../../../shared/demoUseCases.js'
import { FieldLabel, FormSaveBar, FormSection, FormSectionsToolbar, useFormSections, type FormSectionColor } from '../FormSection.js'

// The form for one use case (Playbooks → Use Cases, v1.547.0), in the order a
// use case is told: the goal first, then the value statements, the story and
// the questions it draws on. Its steps are added on the page, under Show.

/** Something a use case can pick: a value statement, a story or an open-ended question. */
export interface UseCasePick { id: string; label: string; hint?: string }

export interface UseCaseLibraries {
  values: UseCasePick[]
  stories: UseCasePick[]
  questions: UseCasePick[]
  /** Outcomes added on Playbooks → Outcomes, offered after the built-in ones. */
  outcomes: { id: string; label: string }[]
}

interface Form {
  title: string
  goal: string
  successSignal: string
  /** Built-in outcomes as `key:<key>`, added ones by id: one picker holds both. */
  outcomes: string[]
  valueIds: string[]
  storyIds: string[]
  questionIds: string[]
}

const KEY = 'key:'
const EMPTY: Form = { title: '', goal: '', successSignal: '', outcomes: [], valueIds: [], storyIds: [], questionIds: [] }

function formOf(u: DemoUseCase): Form {
  return {
    title: u.title, goal: u.goal, successSignal: u.successSignal,
    outcomes: [...u.outcomeKeys.map((k) => `${KEY}${k}`), ...u.outcomeIds],
    valueIds: u.valueIds, storyIds: u.storyIds, questionIds: u.questionIds,
  }
}

/** A list to tick from, in the library's order; what is ticked is kept in the order it was ticked. */
function PickList({ items, selected, onChange, emptyText, section, sectionLabel }: {
  items: readonly UseCasePick[]
  selected: readonly string[]
  onChange: (next: string[]) => void
  emptyText: string
  /** The Playbooks page the items are written on. */
  section: string
  sectionLabel: string
}) {
  const full = selected.length >= USE_CASE_PICKS_MAX
  const link = (
    <a href={`/playbooks?section=${section}`} target="_blank" rel="noreferrer" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{sectionLabel}</a>
  )
  if (items.length === 0) return <p className="text-xs text-gray-500 dark:text-gray-400">{emptyText} {link}</p>
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-md border border-gray-200 p-2 dark:border-gray-700">
        {items.map((item) => {
          const on = selected.includes(item.id)
          return (
            <li key={item.id}>
              <label className="flex items-start gap-2 rounded px-1 py-0.5 text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800">
                <input
                  type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 dark:border-gray-600"
                  checked={on} disabled={!on && full}
                  onChange={() => onChange(on ? selected.filter((id) => id !== item.id) : [...selected, item.id])}
                />
                <span className="min-w-0">
                  {item.label}
                  {item.hint && <span className="block text-[11px] text-gray-500 dark:text-gray-400">{item.hint}</span>}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      <p className="text-[11px] text-gray-500 dark:text-gray-400">{link}</p>
    </div>
  )
}

export function DemoUseCaseDialog({ open, useCase, productId, productName, libraries, onClose, onSaved }: {
  open: boolean
  /** The use case being edited; null adds one. */
  useCase: DemoUseCase | null
  productId: string
  productName: string
  libraries: UseCaseLibraries
  onClose: () => void
  onSaved: (saved: DemoUseCase, isNew: boolean) => void
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState<Form>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const sections = useFormSections('demoUseCase', { goal: true, value: true, story: false, engage: false })

  const useCaseId = useCase?.id ?? null
  useEffect(() => {
    if (!open) return
    setForm(useCase ? formOf(useCase) : EMPTY)
    setFormError(null)
    // `useCase` is read once when the dialog opens; its id says which one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, useCaseId])

  const missing = form.title.trim() ? [] : [t('admin.demo_use_cases.field_title')]

  async function save() {
    if (!form.title.trim()) return
    setSaving(true)
    setFormError(null)
    const body = {
      title: form.title.trim(),
      goal: form.goal.trim(),
      successSignal: form.successSignal.trim(),
      links: {
        outcomeKeys: form.outcomes.filter((o) => o.startsWith(KEY)).map((o) => o.slice(KEY.length)),
        outcomeIds: form.outcomes.filter((o) => !o.startsWith(KEY)),
        valueIds: form.valueIds,
        storyIds: form.storyIds,
        questionIds: form.questionIds,
      },
    }
    const res = useCase === null
      ? await api.post<DemoUseCase>('/api/playbooks/demo-use-cases', { productId, ...body })
      : await api.patch<DemoUseCase>(`/api/playbooks/demo-use-cases/${useCase.id}`, body)
    setSaving(false)
    if (!res.data) { setFormError(res.error); return }
    onSaved(res.data, useCase === null)
  }

  const pickSections: { key: 'value' | 'story' | 'engage'; icon: LucideIcon; color: FormSectionColor; field: 'valueIds' | 'storyIds' | 'questionIds'; items: UseCasePick[]; section: string }[] = [
    { key: 'value', icon: Gem, color: 'emerald', field: 'valueIds', items: libraries.values, section: 'demo_value_statements' },
    { key: 'story', icon: BookOpenText, color: 'amber', field: 'storyIds', items: libraries.stories, section: 'demo_stories' },
    { key: 'engage', icon: MessagesSquare, color: 'sky', field: 'questionIds', items: libraries.questions, section: 'demo_open_questions' },
  ]

  return (
    <Dialog
      open={open}
      onClose={() => { if (!saving) onClose() }}
      title={useCase === null ? t('admin.demo_use_cases.add_title') : t('admin.demo_use_cases.edit_title')}
      titleIcon={Goal}
      className="max-w-2xl"
    >
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <FormSectionsToolbar title={productName} state={sections} />

        <FormSection
          id="demo-use-case-goal" icon={Goal} color="indigo" title={t('demos.use_case.goal')}
          summary={form.title.trim()}
          status={missing.length === 0 ? { kind: 'done', label: t('admin.users.sections.required_done') } : { kind: 'missing', label: t('admin.users.sections.required_missing') }}
          open={sections.isOpen('goal') || missing.length > 0} onToggle={() => sections.toggle('goal')}
        >
          <div className="flex flex-col gap-3">
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_use_cases.goal_intro')}</p>
            <div className="flex flex-col gap-1">
              <FieldLabel required htmlFor="demo-use-case-title">{t('admin.demo_use_cases.field_title')}</FieldLabel>
              <Input id="demo-use-case-title" value={form.title} maxLength={USE_CASE_TITLE_MAX} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('admin.demo_use_cases.field_title_placeholder')} />
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel optional htmlFor="demo-use-case-goal-text">{t('admin.demo_use_cases.field_goal')}</FieldLabel>
              <Textarea id="demo-use-case-goal-text" rows={3} value={form.goal} maxLength={USE_CASE_GOAL_MAX} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder={t('admin.demo_use_cases.field_goal_placeholder')} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_use_cases.field_goal_hint')}</p>
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel optional>{t('admin.demo_use_cases.field_outcomes')}</FieldLabel>
              <div>
                <MultiSelect
                  label={t('admin.sections.demo_outcomes')} labelIcon={Target} placeholder={t('admin.demo_use_cases.outcomes_none')}
                  options={[
                    ...EXPECTED_OUTCOME_KEYS.filter((k) => k !== 'other').map((k) => ({ value: `${KEY}${k}`, label: t(`demos.outcome.${k}`) })),
                    ...libraries.outcomes.map((o) => ({ value: o.id, label: o.label })),
                  ]}
                  selected={form.outcomes} onChange={(outcomes) => setForm({ ...form, outcomes })}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel optional htmlFor="demo-use-case-signal">{t('demos.use_case.success')}</FieldLabel>
              <Input id="demo-use-case-signal" value={form.successSignal} maxLength={USE_CASE_SIGNAL_MAX} onChange={(e) => setForm({ ...form, successSignal: e.target.value })} placeholder={t('admin.demo_use_cases.field_signal_placeholder')} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_use_cases.field_signal_hint')}</p>
            </div>
          </div>
        </FormSection>

        {pickSections.map((x) => (
          <FormSection
            key={x.key} id={`demo-use-case-${x.key}`} icon={x.icon} color={x.color} title={t(`demos.use_case.${x.key}`)}
            summary={t('admin.demo_use_cases.picked', { count: form[x.field].length })}
            open={sections.isOpen(x.key)} onToggle={() => sections.toggle(x.key)}
          >
            <div className="flex flex-col gap-2">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(`admin.demo_use_cases.${x.key}_hint`)}</p>
              <PickList
                items={x.items} selected={form[x.field]} onChange={(next) => setForm({ ...form, [x.field]: next })}
                emptyText={t('admin.demo_use_cases.pick_empty')} section={x.section} sectionLabel={t('admin.demo_use_cases.pick_open', { page: t(`admin.sections.${x.section}`) })}
              />
            </div>
          </FormSection>
        ))}

        <p className="px-1 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_use_cases.show_note')}</p>

        {formError && (
          <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t(formError, { defaultValue: formError })}</span>
          </div>
        )}

        <FormSaveBar missing={missing}>
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={saving}>
            <X className="mr-1 h-3.5 w-3.5" />{t('common.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={saving || missing.length > 0}>
            {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
            {t('common.save')}
          </Button>
        </FormSaveBar>
      </form>
    </Dialog>
  )
}
