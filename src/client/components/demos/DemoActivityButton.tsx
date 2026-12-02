import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { MonitorActivity, MonitorCheck, Play } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { useDemosEnabled } from '../../store/demos.js'
import { demoActivityAction } from '../../../shared/demoRecord.js'
import type { DemoMeetingPrefill } from '../../../shared/demoMeeting.js'

// The demo button on the Activities page (docs/demos.md, phase 3), on a logged
// activity whose type is marked "This is a demo type" and on a meeting
// suggested as one. It sits in the card's time column, under the times
// (TimeRail, v1.507.0). With no demo yet it is the Plan Demo pill, which opens
// Plan a Demo filled in from the activity or the meeting. Once there is a demo
// the pill gives way to a monitor icon that opens it and lights up while the
// demo waits for its review; in the hour before the meeting it is the Start
// Demo pill. The column is narrow, so a long label wraps inside the pill. Shown only to the owner, with Demos on and the Demos page granted.

const PILL = 'mt-1.5 -ml-1 inline-flex max-w-[calc(100%+0.5rem)] cursor-pointer items-center gap-0.5 rounded-xl border px-1 py-0.5 text-left text-[10px] font-semibold leading-tight'
const PLAN = 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70'
const START = 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70'
const ICON = 'mt-1.5 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors'
const ICON_QUIET = 'border-transparent text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-gray-500 dark:hover:bg-gray-800 dark:hover:text-gray-300'
const ICON_REVIEW = 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700 dark:border-rose-500 dark:bg-rose-600 dark:hover:bg-rose-500'

export function DemoButton({ start, end, demoId, needsReview, planTo, planState }: {
  start: string
  end: string
  /** The caller's own demo for this activity or meeting, if any. */
  demoId: string | null
  /** That demo's meeting has ended and it has no outcome yet. */
  needsReview: boolean
  /** Where Plan a Demo opens when there is no demo yet. */
  planTo: string
  planState?: { meeting: DemoMeetingPrefill; teamId: string }
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const action = demoActivityAction(start, end, !!demoId)

  if (!demoId) {
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); navigate(planTo, planState ? { state: planState } : undefined) }}
        title={t(action === 'log' ? 'demos.activity.log_hint' : 'demos.activity.plan_hint')}
        className={cn(PILL, PLAN)}
      >
        <MonitorActivity className="h-3 w-3 shrink-0" />
        {t('demos.activity.plan')}
      </button>
    )
  }
  const open = (e: React.MouseEvent) => { e.stopPropagation(); navigate(`/demos/${demoId}${needsReview ? '?tab=review' : ''}`) }
  if (action === 'start' && !needsReview) {
    // Inside the hour before the meeting: straight to the presenter view, which asks before it starts the clock.
    const run = (e: React.MouseEvent) => { e.stopPropagation(); navigate(`/demos/${demoId}/run`) }
    return (
      <button type="button" onClick={run} title={t('demos.activity.start_hint')} className={cn(PILL, START)}>
        <Play className="h-3 w-3 shrink-0" />
        {t('demos.activity.start')}
      </button>
    )
  }
  const label = t(needsReview ? 'demos.activity.needs_review_hint' : 'demos.activity.review_hint')
  return (
    <button type="button" onClick={open} title={label} aria-label={label} className={cn(ICON, needsReview ? ICON_REVIEW : ICON_QUIET)}>
      <MonitorCheck className="h-3.5 w-3.5" />
    </button>
  )
}

/** Whether the reader sees demo buttons at all: Demos on and the Demos page granted. */
export function useCanPlanDemos(): boolean {
  const { user } = useCurrentUser()
  const demosOn = useDemosEnabled()
  return demosOn && !!user && hasPermission(user, 'demos')
}

export function DemoActivityButton({ activity }: {
  activity: { id: string; userId: string; startDatetime: string; endDatetime: string; activityTypeIsDemo?: boolean; demoId?: string | null; demoNeedsReview?: boolean }
}) {
  const { user } = useCurrentUser()
  const allowed = useCanPlanDemos()
  if (!allowed || !activity.activityTypeIsDemo || user?.id !== activity.userId) return null
  return (
    <DemoButton
      start={activity.startDatetime} end={activity.endDatetime}
      demoId={activity.demoId ?? null} needsReview={!!activity.demoNeedsReview}
      planTo={`/demos/new?activityId=${encodeURIComponent(activity.id)}`}
    />
  )
}
