import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { ClipboardCheck, ClipboardList, Play, Presentation } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { useDemosEnabled } from '../../store/demos.js'
import { demoActivityAction, type DemoActivityAction } from '../../../shared/demoRecord.js'

// The demo button on an activity whose type is marked "This is a demo type"
// (docs/demos.md, phase 3): Plan a Demo until an hour before the activity
// starts, Start a Demo from then until it ends, then Review demo (a demo was
// planned from it) or Log a demo (none was). Shown only to the activity's
// owner, with Demos on and the Demos page granted. It opens the demo planned
// from the activity, or Plan a Demo filled in from the activity.

const ICONS: Record<DemoActivityAction, typeof Presentation> = {
  plan: Presentation,
  start: Play,
  review: ClipboardCheck,
  log: ClipboardList,
}

const TONE: Record<DemoActivityAction, string> = {
  plan: 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70',
  start: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70',
  review: 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800',
  log: 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800',
}

export function DemoActivityButton({ activity }: {
  activity: { id: string; userId: string; startDatetime: string; endDatetime: string; activityTypeIsDemo?: boolean; demoId?: string | null }
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user } = useCurrentUser()
  const demosOn = useDemosEnabled()
  if (!demosOn || !activity.activityTypeIsDemo || !user || user.id !== activity.userId || !hasPermission(user, 'demos')) return null

  const action = demoActivityAction(activity.startDatetime, activity.endDatetime, !!activity.demoId)
  const Icon = ICONS[action]
  const to = activity.demoId ? `/demos/${activity.demoId}` : `/demos/new?activityId=${encodeURIComponent(activity.id)}`
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); navigate(to) }}
      title={t(`demos.activity.${action}_hint`)}
      className={cn('ml-1 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', TONE[action])}
    >
      <Icon className="h-3 w-3" />
      {t(`demos.activity.${action}`)}
    </button>
  )
}
