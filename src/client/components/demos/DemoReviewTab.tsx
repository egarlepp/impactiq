import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, Circle, ClipboardCheck, ListTodo, Plus, Save, Trash2 } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { Textarea } from '../ui/textarea.js'
import { cn } from '../../lib/utils.js'
import type { DemoDetail, DemoSummary } from '../../../shared/demoRecord.js'
import {
  DEMO_FOLLOW_UPS_MAX, DEMO_FOLLOW_UP_TEXT_MAX, DEMO_NEXT_STEP_MAX, DEMO_OUTCOME_KEYS, DEMO_OUTCOME_SUMMARY_MAX, isDemoOutcomeKey,
  type DemoFollowUp, type DemoOutcomeKey,
} from '../../../shared/demoReview.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'
import { DEMO_AUTO_END_OVERRUN_HOURS, DEMO_AUTO_END_PAUSE_HOURS } from '../../../shared/demoRun.js'
import { CARD, ERROR_BOX, MUTED_PILL, OK_PILL, REVIEW_PILL, formatDemoDay, formatDemoTime } from './demoUi.js'
import { BODY, LABEL, SECTION_TITLE } from './DemoTabs.js'
import { DemoRunSummary } from './DemoRunSummary.js'
import { DemoWrapupCard } from './DemoWrapupCard.js'

// The Review tab: what came of the demo. Its owner picks an outcome, writes a
// short summary and the next step, and lists the follow-ups; saving an outcome
// marks the demo completed. Everyone else who can open the demo reads it.

const FIELD_LABEL = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300'

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `f${Date.now()}${Math.round(Math.random() * 1e6)}`
}

function ReadOnly({ demo }: { demo: DemoDetail }) {
  const { t, i18n } = useTranslation()
  if (!demo.outcome && !demo.outcomeSummary && !demo.nextStep && demo.followUps.length === 0) {
    return (
      <div className={cn(CARD, 'flex flex-col items-center gap-2 py-8 text-center')}>
        <ClipboardCheck className="h-7 w-7 text-indigo-500 dark:text-indigo-400" />
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('demos.review.not_reviewed')}</p>
        <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('demos.review.not_reviewed_hint', { name: demo.ownerName })}</p>
      </div>
    )
  }
  return (
    <section className={CARD}>
      <h3 className={SECTION_TITLE}><ClipboardCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.review.title')}</h3>
      <dl className="flex flex-col gap-3">
        <div>
          <dt className={LABEL}>{t('demos.review.outcome_label')}</dt>
          <dd className="mt-1">
            {demo.outcome
              ? <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t(`demos.review.outcome.${demo.outcome}`)}</span>
              : <span className={MUTED_PILL}><Circle className="h-3 w-3" />{t('demos.review.outcome_none')}</span>}
            {demo.reviewedAt && <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{formatDemoTime(demo.reviewedAt, i18n.language)}</span>}
          </dd>
        </div>
        {demo.outcomeSummary && <div><dt className={LABEL}>{t('demos.review.summary_label')}</dt><dd className={cn(BODY, 'mt-1 whitespace-pre-wrap break-words')}>{demo.outcomeSummary}</dd></div>}
        {demo.nextStep && <div><dt className={LABEL}>{t('demos.review.next_step_label')}</dt><dd className={cn(BODY, 'mt-1 break-words')}>{demo.nextStep}</dd></div>}
        {demo.followUps.length > 0 && (
          <div>
            <dt className={LABEL}>{t('demos.review.follow_ups_label')}</dt>
            <dd className="mt-1">
              <ul className="flex flex-col gap-1">
                {demo.followUps.map((f) => (
                  <li key={f.id} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    {f.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-gray-300 dark:text-gray-600" />}
                    <span className={cn('min-w-0 break-words', f.done && 'text-gray-400 line-through dark:text-gray-500')}>{f.text}</span>
                    {f.due && <span className="ml-auto shrink-0 text-xs text-gray-500 dark:text-gray-400">{formatDemoDay(f.due, i18n.language)}</span>}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
    </section>
  )
}

function ReviewForm({ demo, onSaved }: { demo: DemoDetail; onSaved: (saved: DemoSummary) => void }) {
  const { t } = useTranslation()
  const [outcome, setOutcome] = useState<DemoOutcomeKey | ''>(demo.outcome ?? '')
  const [summary, setSummary] = useState(demo.outcomeSummary)
  const [nextStep, setNextStep] = useState(demo.nextStep)
  const [followUps, setFollowUps] = useState<DemoFollowUp[]>(demo.followUps)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const touch = () => setSaved(false)
  const patchFollowUp = (id: string, change: Partial<DemoFollowUp>) => { touch(); setFollowUps((list) => list.map((f) => (f.id === id ? { ...f, ...change } : f))) }

  async function save() {
    setBusy(true)
    setError(null)
    const res = await api.patch<DemoSummary>(`/api/demos/${demo.id}/review`, {
      outcome: outcome === '' ? null : outcome,
      outcomeSummary: summary,
      nextStep,
      followUps,
    })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    setFollowUps(res.data.followUps)
    setSaved(true)
    onSaved(res.data)
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
      {demoNeedsReview(demo) && (
        <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          <ClipboardCheck className="mt-0.5 h-4 w-4 shrink-0" /><span>{demo.runEndedAt && demo.runAutoEnded && demo.runAutoEndReason === 'overran'
            ? t('demos.review.run_auto_ended_overran_banner', { hours: DEMO_AUTO_END_OVERRUN_HOURS })
            : t(demo.runEndedAt ? (demo.runAutoEnded ? 'demos.review.run_auto_ended_banner' : 'demos.review.run_ended_banner') : 'demos.review.needs_review_banner', { hours: DEMO_AUTO_END_PAUSE_HOURS })}</span>
        </div>
      )}
      <section className={CARD}>
        <h3 className={SECTION_TITLE}><ClipboardCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.review.title')}</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={FIELD_LABEL} htmlFor="demo-review-outcome">{t('demos.review.outcome_label')}</label>
            <Select id="demo-review-outcome" value={outcome} onChange={(e) => { touch(); setOutcome(isDemoOutcomeKey(e.target.value) ? e.target.value : '') }}>
              <option value="">{t('demos.review.outcome_none')}</option>
              {DEMO_OUTCOME_KEYS.map((k) => <option key={k} value={k}>{t(`demos.review.outcome.${k}`)}</option>)}
            </Select>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.review.outcome_hint')}</p>
          </div>
          <div>
            <label className={FIELD_LABEL} htmlFor="demo-review-next">{t('demos.review.next_step_label')}</label>
            <Input id="demo-review-next" value={nextStep} maxLength={DEMO_NEXT_STEP_MAX} placeholder={t('demos.review.next_step_placeholder')} onChange={(e) => { touch(); setNextStep(e.target.value) }} />
          </div>
          <div className="sm:col-span-2">
            <label className={FIELD_LABEL} htmlFor="demo-review-summary">{t('demos.review.summary_label')}</label>
            <Textarea id="demo-review-summary" rows={4} value={summary} maxLength={DEMO_OUTCOME_SUMMARY_MAX} placeholder={t('demos.review.summary_placeholder')} onChange={(e) => { touch(); setSummary(e.target.value) }} />
          </div>
        </div>
      </section>

      <section className={CARD}>
        <h3 className={SECTION_TITLE}><ListTodo className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.review.follow_ups_label')}</h3>
        {followUps.length === 0 && <p className="mb-2 text-sm text-gray-500 dark:text-gray-400">{t('demos.review.follow_ups_empty')}</p>}
        <ul className="flex flex-col gap-2">
          {followUps.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2">
              <input
                type="checkbox" checked={f.done} onChange={(e) => patchFollowUp(f.id, { done: e.target.checked })}
                aria-label={t('demos.review.follow_up_done')} title={t('demos.review.follow_up_done')}
                className="h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900"
              />
              <Input
                className="min-w-0 flex-1 basis-48" value={f.text} maxLength={DEMO_FOLLOW_UP_TEXT_MAX}
                placeholder={t('demos.review.follow_up_placeholder')} aria-label={t('demos.review.follow_up_text')}
                onChange={(e) => patchFollowUp(f.id, { text: e.target.value })}
              />
              <Input
                type="date" className="w-40 shrink-0" value={f.due ?? ''} aria-label={t('demos.review.follow_up_due')} title={t('demos.review.follow_up_due')}
                onChange={(e) => patchFollowUp(f.id, { due: e.target.value || null })}
              />
              <Button
                type="button" size="sm" variant="ghost" aria-label={t('demos.review.follow_up_remove')} title={t('demos.review.follow_up_remove')}
                onClick={() => { touch(); setFollowUps((list) => list.filter((x) => x.id !== f.id)) }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-3">
          <Button
            type="button" size="sm" variant="outline" disabled={followUps.length >= DEMO_FOLLOW_UPS_MAX}
            onClick={() => { touch(); setFollowUps((list) => [...list, { id: newId(), text: '', done: false, due: null }]) }}
          >
            <Plus className="h-3.5 w-3.5" />{t('demos.review.follow_up_add')}
          </Button>
        </div>
      </section>

      {error && <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}><Save className="h-3.5 w-3.5" />{t('demos.review.save')}</Button>
        {saved && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.review.saved')}</span>}
        {!saved && demo.outcome === null && outcome === '' && <span className={REVIEW_PILL}><ClipboardCheck className="h-3 w-3" />{t('demos.review.pick_outcome')}</span>}
      </div>
    </form>
  )
}

export function DemoReviewTab({ demo, onSaved }: { demo: DemoDetail; onSaved: (saved: DemoSummary) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <DemoRunSummary demo={demo} onSaved={onSaved} />
      {demo.isOwner ? <ReviewForm key={demo.id} demo={demo} onSaved={onSaved} /> : <ReadOnly demo={demo} />}
      <DemoWrapupCard key={`wrapup-${demo.id}`} demo={demo} onSaved={onSaved} />
    </div>
  )
}
