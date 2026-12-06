import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CheckCircle2, Play } from 'lucide-react'
import { buttonVariants } from '../ui/button.js'
import { cn } from '../../lib/utils.js'
import { demoMeetingEnd, demoStartState } from '../../../shared/demoBoard.js'
import type { DemoSummary } from '../../../shared/demoRecord.js'
import { formatDemoTime } from './demoUi.js'

// The Start Demo button in a demo's header (v1.544.0). While the demo is still
// to come it opens the presenter view; once it is over the button stays in its
// place grayed out and says why on hover. It is not a disabled <button>, since
// browsers show no hover text on one: it is a focusable element marked
// aria-disabled, so the reason reaches the mouse, the keyboard and screen readers.

const OFF = 'inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-md border border-gray-200 bg-gray-100 px-3 text-xs font-semibold text-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-400 dark:focus-visible:ring-gray-500'

export function DemoStartButton({ demo }: { demo: Pick<DemoSummary, 'id' | 'status' | 'scheduledStart' | 'meetingMinutes' | 'runStartedAt' | 'runEndedAt'> }) {
  const { t, i18n } = useTranslation()
  const state = demoStartState(demo)
  if (state === 'none') return null
  if (state === 'start' || state === 'resume') {
    const running = state === 'resume'
    return (
      <Link to={`/demos/${demo.id}/run`} className={buttonVariants({ size: 'sm' })} title={t(running ? 'demos.run.resume_button_hint' : 'demos.run.start_button_hint')}>
        <Play className="h-3.5 w-3.5" />{t(running ? 'demos.run.resume_button' : 'demos.run.start_button')}
      </Link>
    )
  }
  const end = demoMeetingEnd(demo)
  const at = (iso: string | null | undefined) => (iso ? formatDemoTime(iso, i18n.language) : '')
  const label = state === 'over' ? t('demos.run.start_button') : t(state === 'presented' ? 'demos.run.presented_button' : 'demos.run.completed_button')
  const hint = state === 'over'
    ? t('demos.run.over_hint', { date: at(end?.toISOString()) })
    : state === 'presented' ? t('demos.run.presented_hint', { date: at(demo.runEndedAt) }) : t('demos.run.completed_hint')
  const Icon = state === 'over' ? Play : CheckCircle2
  return (
    <span role="button" tabIndex={0} aria-disabled="true" aria-label={`${label}. ${hint}`} title={hint} className={cn(OFF)}>
      <Icon className="h-3.5 w-3.5" />{label}
    </span>
  )
}
