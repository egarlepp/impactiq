import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertCircle, CircleDashed, Clock, Flag, ListChecks, Pause, Play, RotateCcw, SkipForward, StickyNote, Timer, TimerOff } from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button, buttonVariants } from '../ui/button.js'
import type { DemoDetail, DemoSummary } from '../../../shared/demoRecord.js'
import { DEMO_AUTO_END_OVERRUN_HOURS, DEMO_AUTO_END_PAUSE_HOURS, formatRunClock, runElapsedSeconds, runPausedSeconds, summarizeRun, type DemoRun, type DemoRunView } from '../../../shared/demoRun.js'
import { CARD, ERROR_BOX, formatDemoTime } from './demoUi.js'
import { BODY, LABEL, SECTION_TITLE } from './DemoTabs.js'

// What the run came to, on top of the Review tab: how long the demo was
// presented, which steps were shown, skipped or never reached, the competitors
// that came up and the presenter's step notes (theirs alone). Nothing shows for
// a demo that was never run.

export function DemoRunSummary({ demo, onSaved }: { demo: DemoDetail; onSaved: (saved: DemoSummary) => void }) {
  const { t, i18n } = useTranslation()
  const [run, setRun] = useState<DemoRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const started = demo.runStartedAt

  useEffect(() => {
    if (!started) { setRun(null); return }
    let cancelled = false
    void api.get<DemoRunView>(`/api/demos/${encodeURIComponent(demo.id)}/run`).then((res) => {
      if (cancelled) return
      if (res.data) setRun(res.data.run)
      else setError(res.error ?? 'errors.network')
    })
    return () => { cancelled = true }
  }, [demo.id, started, demo.runEndedAt])

  if (!started) return null
  if (error) return <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>
  if (!run) return null

  const reset = async () => {
    if (!window.confirm(t('demos.run.reset_confirm'))) return
    setBusy(true)
    const res = await api.post<DemoRun | null>(`/api/demos/${encodeURIComponent(demo.id)}/run/reset`, {})
    setBusy(false)
    if (res.error) { setError(res.error); return }
    onSaved({ ...demo, status: 'planned', runStartedAt: null, runEndedAt: null })
  }

  const sum = summarizeRun(demo.plan.steps, run.state)
  const running = !run.endedAt
  const names = (list: { title: string }[]) => (list.length === 0 ? t('demos.run.summary_none') : list.map((s) => s.title).join(' · '))
  const mentioned = demo.competitors.filter((c) => run.state.competitorIds.includes(c.id))
  const noted = demo.plan.steps.filter((s) => run.state.stepNotes[s.id]?.trim())
  const canReset = demo.isOwner && !demo.disposition && demo.status !== 'completed' && demo.status !== 'abandoned'
  const facts = [
    { icon: Play, label: t('demos.run.summary_started'), value: formatDemoTime(run.startedAt, i18n.language) },
    { icon: Timer, label: t('demos.run.summary_time'), value: `${formatRunClock(runElapsedSeconds(run))} / ${t('demos.minutes', { count: sum.plannedMinutes })}` },
    ...(run.pauseCount > 0 ? [{ icon: Pause, label: t('demos.run.summary_paused'), value: `${formatRunClock(runPausedSeconds(run))} (${run.pauseCount}×)` }] : []),
  ]
  const lists = [
    { icon: ListChecks, label: t('demos.run.summary_shown'), value: names(sum.shown) },
    ...(sum.skipped.length > 0 ? [{ icon: SkipForward, label: t('demos.run.summary_skipped'), value: names(sum.skipped) }] : []),
    ...(sum.notReached.length > 0 ? [{ icon: CircleDashed, label: t('demos.run.summary_not_reached'), value: names(sum.notReached) }] : []),
    ...(mentioned.length > 0 ? [{ icon: Flag, label: t('demos.run.summary_competitors'), value: mentioned.map((c) => c.competitor).join(' · ') }] : []),
  ]

  return (
    <section className={CARD}>
      <CardBar className="justify-start gap-2">
        <h3 className={cn(SECTION_TITLE, 'flex-1')}><Clock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t(running ? 'demos.run.summary_title_running' : 'demos.run.summary_title')}</h3>
        {demo.isOwner && running && <Link to={`/demos/${demo.id}/run`} className={buttonVariants({ size: 'sm' })}><Play className="h-3.5 w-3.5" />{t('demos.run.resume_button')}</Link>}
        {canReset && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void reset()} title={t('demos.run.reset_hint')}><RotateCcw className="h-3.5 w-3.5" />{t('demos.run.reset')}</Button>}
      </CardBar>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-3">
        {facts.map((f) => (
          <div key={f.label} className="flex items-start gap-2">
            <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
            <div className="min-w-0"><dt className={LABEL}>{f.label}</dt><dd className={cn(BODY, 'tabular-nums')}>{f.value}</dd></div>
          </div>
        ))}
      </dl>
      {run.autoEnded && run.endedAt && (
        <p className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <TimerOff className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {run.autoEndReason === 'overran'
              ? t('demos.run.summary_auto_ended_overran', { time: formatDemoTime(run.endedAt, i18n.language), hours: DEMO_AUTO_END_OVERRUN_HOURS })
              : t('demos.run.summary_auto_ended', { time: formatDemoTime(run.endedAt, i18n.language), hours: DEMO_AUTO_END_PAUSE_HOURS })}
            {run.presentedSeconds != null && <> {t('demos.run.summary_auto_ended_counted', { count: run.meetingMinutes })}</>}
          </span>
        </p>
      )}
      <dl className="mt-3 flex flex-col gap-2 border-t border-gray-200 pt-3 dark:border-gray-700">
        {lists.map((f) => (
          <div key={f.label} className="flex items-start gap-2">
            <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
            <div className="min-w-0"><dt className={LABEL}>{f.label}</dt><dd className={cn(BODY, 'break-words')}>{f.value}</dd></div>
          </div>
        ))}
      </dl>
      {noted.length > 0 && (
        <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700">
          <p className={cn(LABEL, 'flex items-center gap-1')}><StickyNote className="h-3.5 w-3.5" />{t('demos.run.summary_notes')}</p>
          <ul className="mt-1.5 flex flex-col gap-2">
            {noted.map((s) => (
              <li key={s.id} className="rounded-md border border-gray-200 p-2.5 dark:border-gray-700">
                <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">{s.title}</p>
                <p className={cn(BODY, 'mt-0.5 whitespace-pre-wrap break-words')}>{run.state.stepNotes[s.id]}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
