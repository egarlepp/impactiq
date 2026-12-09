import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertCircle, Building2, CalendarDays, CheckCircle2, Circle, ClipboardCheck, Clock, ExternalLink, Link2, Lock, Send, Target } from 'lucide-react'
import { api } from '../../lib/api.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { Button, buttonVariants } from '../ui/button.js'
import { cn } from '../../lib/utils.js'
import { typedDemoDeal, type DemoDetail, type DemoSummary } from '../../../shared/demoRecord.js'
import { followUpProgress } from '../../../shared/demoReview.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'
import { DeletedActivityCard } from './DeletedActivityCard.js'
import { ERROR_BOX, MUTED_PILL, OK_PILL, REVIEW_PILL, SIDE_CARD_TONE, formatDemoDay, formatDemoTime, localDay } from './demoUi.js'

// The right pane of the Demos page: what the demo is for (the Opportunity and
// Account on its activity), the activity itself, and where the review stands.

const RAIL_CARD = `rounded-lg border p-3 ${SIDE_CARD_TONE}`
const RAIL_TITLE = 'mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const ROW = 'flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200'
const ROW_ICON = 'mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500'
const MUTED = 'text-xs text-gray-500 dark:text-gray-400'

export function DemoContextRail({ demo, onReview, onSaved, onActivityLinked }: { demo: DemoDetail; onReview: () => void; onSaved: (saved: DemoSummary) => void; onActivityLinked: (saved: DemoSummary) => void }) {
  const { t, i18n } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const typed = typedDemoDeal(demo)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const progress = followUpProgress(demo.followUps)
  const needsReview = demoNeedsReview(demo)

  // Ticking a follow-up saves just the follow-ups; the rest of the review stays as it is.
  async function tick(id: string, done: boolean) {
    setBusy(true)
    setError(null)
    const res = await api.patch<DemoSummary>(`/api/demos/${demo.id}/review`, { followUps: demo.followUps.map((f) => (f.id === id ? { ...f, done } : f)) })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    onSaved(res.data)
  }

  return (
    <div className="flex flex-col gap-3 print:hidden">
      <section className={RAIL_CARD}>
        <h3 className={RAIL_TITLE}><Link2 className="h-3.5 w-3.5" />{t('demos.rail.for_title')}</h3>
        {(demo.crm && (demo.crm.whatName || demo.crm.accountName)) || typed ? (
          <div className="flex flex-col gap-2">
            {typed?.company && (
              <div className={ROW}><Building2 className={ROW_ICON} /><div className="min-w-0"><p className={MUTED}>{t('demos.plan_page.deal_company_label')}</p><p className="break-words font-medium">{typed.company}</p></div></div>
            )}
            {typed && (
              <div className={ROW}><Target className={ROW_ICON} /><div className="min-w-0"><p className={MUTED}>{t('demos.plan_page.deal_deal_label')}</p><p className="break-words font-medium">{typed.noDeal ? t('demos.plan_page.deal_none') : typed.deal}</p></div></div>
            )}
            {demo.crm?.whatName && demo.crm.whatType !== 'Account' && (
              <div className={ROW}><Target className={ROW_ICON} /><div className="min-w-0"><p className={MUTED}>{t('sf.opportunity', { context: crmCtx })}</p><p className="break-words font-medium">{demo.crm.whatName}</p></div></div>
            )}
            {demo.crm && (demo.crm.accountName || demo.crm.whatType === 'Account') && (
              <div className={ROW}><Building2 className={ROW_ICON} /><div className="min-w-0"><p className={MUTED}>{t('sf.account', { context: crmCtx })}</p><p className="break-words font-medium">{demo.crm.accountName ?? demo.crm.whatName}</p></div></div>
            )}
          </div>
        ) : <p className={MUTED}>{t(demo.activityId ? 'demos.rail.no_record' : 'demos.rail.no_activity')}</p>}
      </section>

      {demo.deletedActivity && (
        <DeletedActivityCard demoId={demo.id} deleted={demo.deletedActivity} isOwner={demo.isOwner} onLinked={onActivityLinked} />
      )}

      {demo.activity && (
        <section className={RAIL_CARD}>
          <h3 className={RAIL_TITLE}><CalendarDays className="h-3.5 w-3.5" />{t('demos.rail.activity_title')}</h3>
          <p className="flex items-start gap-1.5 break-words text-sm font-medium text-gray-900 dark:text-gray-100">
            {demo.activity.title === null && <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />}
            <span className="min-w-0">{demo.activity.title ?? t('private_meeting.title')}</span>
          </p>
          <p className={cn(MUTED, 'mt-1')}>{formatDemoTime(demo.activity.start, i18n.language)}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.metrics.hours_value', { hours: demo.activity.effortHours.toLocaleString(i18n.language, { maximumFractionDigits: 2 }) })}</span>
            {demo.activity.status === 'submitted'
              ? <span className={OK_PILL}><Send className="h-3 w-3" />{t('demos.rail.activity_submitted')}</span>
              : <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.rail.activity_draft')}</span>}
          </div>
          {demo.isOwner && (
            <Link to={`/?openActivityId=${demo.activity.id}&startDate=${localDay(demo.activity.start)}`} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'mt-3')}>
              <ExternalLink className="h-3.5 w-3.5" />{t('demos.rail.open_activity')}
            </Link>
          )}
        </section>
      )}

      <section className={RAIL_CARD}>
        <h3 className={RAIL_TITLE}><ClipboardCheck className="h-3.5 w-3.5" />{t('demos.rail.after_title')}</h3>
        <div className="flex flex-wrap gap-1">
          {demo.outcome
            ? <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t(`demos.review.outcome.${demo.outcome}`)}</span>
            : needsReview
              ? <span className={REVIEW_PILL}><ClipboardCheck className="h-3 w-3" />{t('demos.status.needs_review')}</span>
              : <span className={MUTED_PILL}><Circle className="h-3 w-3" />{t('demos.review.outcome_none')}</span>}
        </div>
        {demo.nextStep && <p className="mt-2 break-words text-sm text-gray-800 dark:text-gray-200"><span className={MUTED}>{t('demos.review.next_step_label')}: </span>{demo.nextStep}</p>}
        {demo.followUps.length > 0 && (
          <>
            <p className={cn(MUTED, 'mt-2')}>{t('demos.lifecycle.follow_ups', progress)}</p>
            <ul className="mt-1 flex flex-col gap-1">
              {demo.followUps.map((f) => (
                <li key={f.id}>
                  <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="checkbox" checked={f.done} disabled={!demo.isOwner || busy} onChange={(e) => void tick(f.id, e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900"
                    />
                    <span className={cn('min-w-0 break-words', f.done && 'text-gray-400 line-through dark:text-gray-500')}>
                      {f.text}{f.due && <span className={cn(MUTED, 'block no-underline')}>{formatDemoDay(f.due, i18n.language)}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        {error && <div className={cn(ERROR_BOX, 'mt-2')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
        <Button size="sm" variant={needsReview && demo.isOwner ? 'default' : 'outline'} className="mt-3" onClick={onReview}>
          <ClipboardCheck className="h-3.5 w-3.5" />{t(demo.isOwner && !demo.outcome ? 'demos.rail.review_now' : 'demos.lifecycle.open_review')}
        </Button>
      </section>
    </div>
  )
}
