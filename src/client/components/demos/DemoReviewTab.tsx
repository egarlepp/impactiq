import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, ClipboardCheck, ListTodo, Save, Trash2 } from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Textarea } from '../ui/textarea.js'
import { cn } from '../../lib/utils.js'
import type { DemoDetail, DemoSummary } from '../../../shared/demoRecord.js'
import {
  DEMO_DISPOSITIONS, DEMO_FOLLOW_UPS_MAX, DEMO_FOLLOW_UP_TEXT_MAX, DEMO_OUTCOME_SUMMARY_MAX, dispositionNeedsAssessment,
  type DemoDisposition, type DemoFollowUp,
} from '../../../shared/demoReview.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'
import { DEMO_AUTO_END_OVERRUN_HOURS, DEMO_AUTO_END_PAUSE_HOURS } from '../../../shared/demoRun.js'
import { CARD, DISPOSITION_LOOK, ERROR_BOX, OK_PILL, REVIEW_PILL, ReviewPickLabel, formatDemoDay, formatDemoTime } from './demoUi.js'
import { BODY, LABEL, SECTION_TITLE } from './DemoTabs.js'
import { DemoRunSummary } from './DemoRunSummary.js'
import { DemoWrapupCard } from './DemoWrapupCard.js'
import { ReviewChoiceGlyph } from './ReviewChoiceGlyph.js'
import { ReviewChoiceChips, ReviewChoiceDropdown, pickReady, pickValue, useReviewChoices, type ReviewPickValue } from './ReviewChoicePicker.js'
import { FollowUpAddMenu, followUpFrom } from './DemoFollowUps.js'

// The Review tab: what came of the demo (v1.582.0). Its owner says whether it took place
// (Disposition: Completed, No-Show or Cancelled); a Completed demo also takes a Technical
// Assessment and a Technical Sentiment. Then an optional Next Step, a short summary and the
// follow-ups. The lists come from Playbooks → After The Demo; a name can be written in.
// Saving a disposition marks the demo completed. Everyone else who can open the demo reads it.

const FIELD_LABEL = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300'
const SEG = 'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors'
const SEG_OFF = 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800'
const SEG_ON = 'border-[var(--color-primary-light,#4f46e5)] bg-[color-mix(in_srgb,var(--color-primary-light,#4f46e5)_10%,white)] text-gray-900 ring-1 ring-[var(--color-primary-light,#4f46e5)] dark:border-[var(--color-primary-dark,#818cf8)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#818cf8)_20%,transparent)] dark:text-gray-50 dark:ring-[var(--color-primary-dark,#818cf8)]'

function ReadOnly({ demo }: { demo: DemoDetail }) {
  const { t, i18n } = useTranslation()
  if (!demo.disposition && !demo.outcomeSummary && demo.followUps.length === 0) {
    return (
      <div className={cn(CARD, 'flex flex-col items-center gap-2 py-8 text-center')}>
        <ClipboardCheck className="h-7 w-7 text-indigo-500 dark:text-indigo-400" />
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('demos.review.not_reviewed')}</p>
        <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('demos.review.not_reviewed_hint', { name: demo.ownerName })}</p>
      </div>
    )
  }
  const look = demo.disposition ? DISPOSITION_LOOK[demo.disposition] : null
  return (
    <section className={CARD}>
      <CardBar>
        <h3 className={SECTION_TITLE}><ClipboardCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.review.title')}</h3>
      </CardBar>
      <dl className="flex flex-col gap-3">
        <div>
          <dt className={LABEL}>{t('demos.review.disposition_label')}</dt>
          <dd className="mt-1">
            {demo.disposition && look
              ? <span className={look.pill}><look.Icon className="h-3 w-3" />{t(`demos.review.disposition.${demo.disposition}`)}</span>
              : <span className="text-sm text-gray-500 dark:text-gray-400">{t('demos.review.not_reviewed_short')}</span>}
            {demo.reviewedAt && <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{formatDemoTime(demo.reviewedAt, i18n.language)}</span>}
          </dd>
        </div>
        {demo.assessment && <div><dt className={LABEL}>{t('demos.review.assessment_label')}</dt><dd className={cn(BODY, 'mt-1')}><ReviewPickLabel pick={demo.assessment} /></dd></div>}
        {demo.sentiment && <div><dt className={LABEL}>{t('demos.review.sentiment_label')}</dt><dd className={cn(BODY, 'mt-1')}><ReviewPickLabel pick={demo.sentiment} /></dd></div>}
        {demo.nextStep && <div><dt className={LABEL}>{t('demos.review.next_step_label')}</dt><dd className={cn(BODY, 'mt-1')}><ReviewPickLabel pick={demo.nextStep} /></dd></div>}
        {demo.outcomeSummary && <div><dt className={LABEL}>{t('demos.review.summary_label')}</dt><dd className={cn(BODY, 'mt-1 whitespace-pre-wrap break-words')}>{demo.outcomeSummary}</dd></div>}
        {demo.followUps.length > 0 && (
          <div>
            <dt className={LABEL}>{t('demos.review.follow_ups_label')}</dt>
            <dd className="mt-1">
              <ul className="flex flex-col gap-1">
                {demo.followUps.map((f) => (
                  <li key={f.id} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <CheckCircle2 className={cn('mt-0.5 h-4 w-4 shrink-0', f.done ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-300 dark:text-gray-600')} />
                    {f.icon && <ReviewChoiceGlyph item={f} className="mt-0.5 h-3.5 w-3.5" />}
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

/** What the route takes for a pick: an id, a trimmed name, or nothing. */
function pickBody(v: ReviewPickValue): ReviewPickValue {
  if (v === null || 'choiceId' in v) return v
  const name = v.writeIn.trim()
  return name ? { writeIn: name } : null
}

function ReviewForm({ demo, onSaved }: { demo: DemoDetail; onSaved: (saved: DemoSummary) => void }) {
  const { t } = useTranslation()
  const { items } = useReviewChoices(demo.id, true)
  const [disposition, setDisposition] = useState<DemoDisposition | null>(demo.disposition)
  const [assessment, setAssessment] = useState<ReviewPickValue>(pickValue(demo.assessment))
  const [sentiment, setSentiment] = useState<ReviewPickValue>(pickValue(demo.sentiment))
  const [nextStep, setNextStep] = useState<ReviewPickValue>(pickValue(demo.nextStep))
  const [summary, setSummary] = useState(demo.outcomeSummary)
  const [followUps, setFollowUps] = useState<DemoFollowUp[]>(demo.followUps)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [tried, setTried] = useState(false)
  const touch = () => setSaved(false)
  const patchFollowUp = (id: string, change: Partial<DemoFollowUp>) => { touch(); setFollowUps((list) => list.map((f) => (f.id === id ? { ...f, ...change } : f))) }
  const completed = dispositionNeedsAssessment(disposition)
  const missingAssessment = completed && !pickReady(assessment)
  const missingSentiment = completed && !pickReady(sentiment)

  async function save() {
    setTried(true)
    if (missingAssessment || missingSentiment) { setError('errors.demos.review_needs_assessment'); return }
    setBusy(true)
    setError(null)
    const res = await api.patch<DemoSummary>(`/api/demos/${demo.id}/review`, {
      disposition,
      assessment: completed ? pickBody(assessment) : null,
      sentiment: completed ? pickBody(sentiment) : null,
      nextStep: disposition ? pickBody(nextStep) : null,
      outcomeSummary: summary,
      followUps: followUps.map(({ id, text, done, due, choiceId }) => ({ id, text, done, due, choiceId })),
    })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    // Written-in names are now items of their own: read them back as picks.
    setAssessment(pickValue(res.data.assessment))
    setSentiment(pickValue(res.data.sentiment))
    setNextStep(pickValue(res.data.nextStep))
    setFollowUps(res.data.followUps)
    setSaved(true)
    setTried(false)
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
        <CardBar>
          <h3 className={SECTION_TITLE}><ClipboardCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.review.title')}</h3>
        </CardBar>
        <div className="flex flex-col gap-4">
          <div>
            <span className={FIELD_LABEL} id="demo-review-disposition">{t('demos.review.disposition_label')} <span className="text-rose-600 dark:text-rose-400">*</span></span>
            <div role="radiogroup" aria-labelledby="demo-review-disposition" className="flex flex-wrap gap-1.5">
              {DEMO_DISPOSITIONS.map((d) => {
                const on = disposition === d
                const { Icon } = DISPOSITION_LOOK[d]
                return (
                  <button key={d} type="button" role="radio" aria-checked={on} className={cn(SEG, on ? SEG_ON : SEG_OFF)} onClick={() => { touch(); setDisposition(on ? null : d) }}>
                    <Icon className="h-4 w-4" />{t(`demos.review.disposition.${d}`)}
                  </button>
                )
              })}
            </div>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.review.disposition_hint')}</p>
          </div>

          {completed && (
            <>
              <div>
                <span className={FIELD_LABEL}>{t('demos.review.assessment_label')} <span className="text-rose-600 dark:text-rose-400">*</span></span>
                <ReviewChoiceChips items={items} kind="assessment" current={demo.assessment} value={assessment} label={t('demos.review.assessment_label')} invalid={tried && missingAssessment} onChange={(v) => { touch(); setAssessment(v) }} />
              </div>
              <div>
                <span className={FIELD_LABEL}>{t('demos.review.sentiment_label')} <span className="text-rose-600 dark:text-rose-400">*</span></span>
                <ReviewChoiceChips items={items} kind="sentiment" current={demo.sentiment} value={sentiment} label={t('demos.review.sentiment_label')} invalid={tried && missingSentiment} onChange={(v) => { touch(); setSentiment(v) }} />
              </div>
            </>
          )}

          {disposition && (
            <div className="max-w-md">
              <label className={FIELD_LABEL} htmlFor="demo-review-next">{t('demos.review.next_step_label')}</label>
              <ReviewChoiceDropdown id="demo-review-next" items={items} kind="next_step" current={demo.nextStep} value={nextStep} label={t('demos.review.next_step_label')} placeholder={t('demos.review.next_step_placeholder')} onChange={(v) => { touch(); setNextStep(v) }} />
            </div>
          )}

          <div>
            <label className={FIELD_LABEL} htmlFor="demo-review-summary">{t('demos.review.summary_label')}</label>
            <Textarea id="demo-review-summary" rows={4} value={summary} maxLength={DEMO_OUTCOME_SUMMARY_MAX} placeholder={t('demos.review.summary_placeholder')} onChange={(e) => { touch(); setSummary(e.target.value) }} />
          </div>
        </div>
      </section>

      <section className={CARD}>
        <CardBar>
          <h3 className={SECTION_TITLE}><ListTodo className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.review.follow_ups_label')}</h3>
        </CardBar>
        {followUps.length === 0 && <p className="mb-2 text-sm text-gray-500 dark:text-gray-400">{t('demos.review.follow_ups_empty')}</p>}
        <ul className="flex flex-col gap-2">
          {followUps.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2">
              <input
                type="checkbox" checked={f.done} onChange={(e) => patchFollowUp(f.id, { done: e.target.checked })}
                aria-label={t('demos.review.follow_up_done')} title={t('demos.review.follow_up_done')}
                className="h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900"
              />
              {f.icon && <ReviewChoiceGlyph item={f} className="h-4 w-4" />}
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
          <FollowUpAddMenu
            items={items} disabled={followUps.length >= DEMO_FOLLOW_UPS_MAX}
            onPick={(item) => { touch(); setFollowUps((list) => [...list, followUpFrom(item, t)]) }}
            onWriteIn={() => { touch(); setFollowUps((list) => [...list, followUpFrom(null, t)]) }}
          />
        </div>
      </section>

      {error && <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}><Save className="h-3.5 w-3.5" />{t('demos.review.save')}</Button>
        {saved && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.review.saved')}</span>}
        {!saved && demo.disposition === null && disposition === null && <span className={REVIEW_PILL}><ClipboardCheck className="h-3 w-3" />{t('demos.review.pick_disposition')}</span>}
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
