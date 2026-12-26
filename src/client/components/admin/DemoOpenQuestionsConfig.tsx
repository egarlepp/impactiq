import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, ListPlus, MessagesSquare } from 'lucide-react'
import { api } from '../../lib/api.js'
import { openQuestionStarterItems } from '../../lib/openQuestionStarter.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import { FieldLabel } from './FormSection.js'
import { AskDuringField, AskDuringPills, useAskTargets } from './demoContent/AskDuringField.js'
import { askTargetsInScope, asksInTargets, type QuestionAsk } from '../../../shared/demoQuestionLinks.js'
import { ScopedLibraryPage, type ScopedLibraryConfig } from './demoContent/ScopedLibraryPage.js'
import {
  OPEN_QUESTION_GROUP_MAX, OPEN_QUESTION_MAX, SCRIPT_LIBRARY_MAX, groupByHeading, type DemoOpenQuestion,
} from '../../../shared/demoScriptLibrary.js'

// Playbooks → Build The Script → Open-Ended Questions (v1.543.0, docs/demos.md):
// questions asked aloud while showing something, to get the buyer talking.
// Listed under optional headings; Add Starter Questions adds a short set.

interface Form { question: string; groupLabel: string; askDuring: QuestionAsk[] }

export function DemoOpenQuestionsConfig() {
  const { t } = useTranslation()
  const [starterBusy, setStarterBusy] = useState(false)
  // What the last Add Starter Questions click did: how many were added (0 = all there already).
  const [starterAdded, setStarterAdded] = useState<number | null>(null)
  const [starterError, setStarterError] = useState<string | null>(null)
  const targets = useAskTargets()

  const config = useMemo((): ScopedLibraryConfig<DemoOpenQuestion, Form> => {
    async function addStarter(before: number, replace: (next: DemoOpenQuestion[]) => void) {
      setStarterBusy(true)
      setStarterError(null)
      setStarterAdded(null)
      const res = await api.post<DemoOpenQuestion[]>('/api/playbooks/demo-open-questions/starter', { items: openQuestionStarterItems((key) => t(key)) })
      setStarterBusy(false)
      if (!res.data) { setStarterError(res.error ?? 'errors.network'); return }
      replace(res.data)
      setStarterAdded(Math.max(0, res.data.length - before))
    }
    return {
      endpoint: '/api/playbooks/demo-open-questions',
      kind: 'open_questions',
      section: 'demo_open_questions',
      icon: MessagesSquare,
      i18n: 'admin.demo_open_questions',
      max: SCRIPT_LIBRARY_MAX,
      blank: { question: '', groupLabel: '', askDuring: [] },
      toForm: (item) => ({ question: item.question, groupLabel: item.groupLabel, askDuring: item.askDuring ?? [] }),
      missing: (form) => (form.question.trim() ? [] : [t('admin.demo_open_questions.field_question')]),
      body: (form, scope) => ({
        question: form.question.trim(), groupLabel: form.groupLabel.trim(),
        // Left out while the use cases are still loading, so a quick save never clears the ties.
        ...(targets === null ? {} : { askDuring: asksInTargets(form.askDuring, askTargetsInScope(targets, scope)) }),
      }),
      label: (item) => item.question,
      groups: groupByHeading,
      renderPills: (item) => <AskDuringPills asks={item.askDuring} targets={targets === null ? null : askTargetsInScope(targets, item)} />,
      renderAfterScope: (form, set, scope) => (
        <AskDuringField id="demo-open-question-ask" targets={targets === null ? null : askTargetsInScope(targets, scope)} value={form.askDuring} onChange={(askDuring) => set({ askDuring })} />
      ),
      renderRow: (item) => <p className="text-sm font-medium italic text-gray-900 dark:text-gray-100">{item.question}</p>,
      renderFields: (form, set, items) => (
        <>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-open-question">{t('admin.demo_open_questions.field_question')}</FieldLabel>
            <Textarea id="demo-open-question" rows={2} value={form.question} maxLength={OPEN_QUESTION_MAX} onChange={(e) => set({ question: e.target.value })} placeholder={t('admin.demo_open_questions.field_question_placeholder')} />
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel htmlFor="demo-open-question-group">{t('admin.demo_open_questions.field_group')}</FieldLabel>
            <Input id="demo-open-question-group" list="demo-open-question-groups" value={form.groupLabel} maxLength={OPEN_QUESTION_GROUP_MAX} onChange={(e) => set({ groupLabel: e.target.value })} placeholder={t('admin.demo_open_questions.field_group_placeholder')} />
            <datalist id="demo-open-question-groups">{groupByHeading(items).filter((g) => g.label !== '').map((g) => <option key={g.label} value={g.label} />)}</datalist>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_open_questions.field_group_hint')}</p>
          </div>
        </>
      ),
      actions: ({ items, replace, busy }) => (
        <Button size="sm" variant="outline" onClick={() => { void addStarter(items.length, replace) }} disabled={starterBusy || busy} title={t('admin.demo_open_questions.starter_hint')}>
          {starterBusy ? <Spinner className="mr-1 h-3 w-3" /> : <ListPlus className="mr-1 h-3.5 w-3.5" />}{t('admin.demo_discovery.starter_add')}
        </Button>
      ),
      notice: starterError ? (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(starterError, { defaultValue: starterError })}</span>
        </div>
      ) : starterAdded !== null ? (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{starterAdded === 0 ? t('admin.demo_discovery.starter_none') : t('admin.demo_discovery.starter_added', { count: starterAdded })}</span>
        </div>
      ) : undefined,
    }
  }, [t, starterBusy, starterAdded, starterError, targets])

  return <ScopedLibraryPage config={config} />
}
