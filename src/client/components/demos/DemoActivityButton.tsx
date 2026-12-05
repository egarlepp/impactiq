import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { MonitorActivity, MonitorCheck, Play } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { useDemosEnabled } from '../../store/demos.js'
import { demoActivityAction } from '../../../shared/demoRecord.js'
import { demoCardStage, type DemoBoardColumn } from '../../../shared/demoBoard.js'
import type { DemoMeetingPrefill } from '../../../shared/demoMeeting.js'

// The demo button on the Activities page (docs/demos.md, phase 3), on a logged
// activity whose type is marked "This is a demo type" and on a meeting
// suggested as one. It is drawn in two places, and each card renders both:
// - `slot="rail"`: the card's time column, under the times (TimeRail). Only the
//   Plan Demo pill lives here, while there is no demo yet; it opens Plan a Demo
//   filled in from the activity or the meeting. The column is narrow, so a long
//   label wraps inside the pill.
// - `slot="title"`: the title row, to the right of the transcripts icon. Once
//   there is a demo, a monitor icon opens it, in the color of the demo's status
//   on the team board (Planning, Ready, Reviewed) and filled red while the demo
//   waits for its review; its hover text starts with that status. In the hour
//   before the meeting it is the Start Demo pill. The icon is sized and spaced
//   like the notes and transcripts icons beside it.
// Shown only to the owner, with Demos on and the Demos page granted.

const PILL = 'mt-1.5 -ml-1 inline-flex max-w-[calc(100%+0.5rem)] cursor-pointer items-center gap-0.5 rounded-xl border px-1 py-0.5 text-left text-[10px] font-semibold leading-tight'
const PLAN = 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70'
const START_PILL = 'ml-1 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium'
const START = 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70'
const ICON = 'inline-flex shrink-0 cursor-pointer items-center justify-center rounded p-0.5 transition-colors'
const ICON_HOVER = 'hover:bg-gray-100 dark:hover:bg-gray-800'
// The same colors as the team board's column heads (DemoBoard.tsx).
const ICON_STAGE: Record<DemoBoardColumn, string> = {
  planning: `text-sky-600 dark:text-sky-400 ${ICON_HOVER}`,
  ready: `text-amber-600 dark:text-amber-400 ${ICON_HOVER}`,
  reviewed: `text-emerald-600 dark:text-emerald-400 ${ICON_HOVER}`,
  needs_review: 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500',
}

export type DemoButtonSlot = 'rail' | 'title'

export function DemoButton({ slot, start, end, demoId, needsReview, reviewed, planTo, planState }: {
  /** Which of the two places this is: the time column (Plan Demo only) or the title row (a planned demo). */
  slot: DemoButtonSlot
  start: string
  end: string
  /** The caller's own demo for this activity or meeting, if any. */
  demoId: string | null
  /** That demo's meeting has ended and it has no outcome yet. */
  needsReview: boolean
  /** That demo has its outcome (completed or abandoned). */
  reviewed: boolean
  /** Where Plan a Demo opens when there is no demo yet. */
  planTo: string
  planState?: { meeting: DemoMeetingPrefill; teamId: string }
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const action = demoActivityAction(start, end, !!demoId)
  // Plan a Demo's Back returns to the Activities week this was clicked on.
  const returnTo = `${location.pathname}${location.search}`

  if (!demoId) {
    if (slot !== 'rail') return null
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); navigate(planTo, { state: { ...planState, returnTo } }) }}
        title={t(action === 'log' ? 'demos.activity.log_hint' : 'demos.activity.plan_hint')}
        className={cn(PILL, PLAN)}
      >
        <MonitorActivity className="h-3 w-3 shrink-0" />
        {t('demos.activity.plan')}
      </button>
    )
  }
  if (slot !== 'title') return null
  const open = (e: React.MouseEvent) => { e.stopPropagation(); navigate(`/demos/${demoId}${needsReview ? '?tab=review' : ''}`) }
  if (action === 'start' && !needsReview) {
    // Inside the hour before the meeting: straight to the presenter view, which asks before it starts the clock.
    const run = (e: React.MouseEvent) => { e.stopPropagation(); navigate(`/demos/${demoId}/run`) }
    return (
      <button type="button" onClick={run} title={t('demos.activity.start_hint')} className={cn(START_PILL, START)}>
        <Play className="h-3 w-3 shrink-0" />
        {t('demos.activity.start')}
      </button>
    )
  }
  const stage = demoCardStage({ reviewed, needsReview, start })
  const label = t('demos.activity.status_hint', {
    status: t(`demos.board.${stage}`),
    hint: t(needsReview ? 'demos.activity.needs_review_hint' : 'demos.activity.review_hint'),
  })
  return (
    <button type="button" onClick={open} title={label} aria-label={label} className={cn(ICON, ICON_STAGE[stage])}>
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

export function DemoActivityButton({ activity, slot }: {
  slot: DemoButtonSlot
  activity: { id: string; userId: string; startDatetime: string; endDatetime: string; activityTypeIsDemo?: boolean; demoId?: string | null; demoNeedsReview?: boolean; demoReviewed?: boolean }
}) {
  const { user } = useCurrentUser()
  const allowed = useCanPlanDemos()
  if (!allowed || !activity.activityTypeIsDemo || user?.id !== activity.userId) return null
  return (
    <DemoButton
      slot={slot}
      start={activity.startDatetime} end={activity.endDatetime}
      demoId={activity.demoId ?? null} needsReview={!!activity.demoNeedsReview} reviewed={!!activity.demoReviewed}
      planTo={`/demos/new?activityId=${encodeURIComponent(activity.id)}`}
    />
  )
}
