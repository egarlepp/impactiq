import { useTranslation } from 'react-i18next'
import { ChartNoAxesGantt, Goal, Pause, X } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { formatRunClock, RUN_SIGNAL_SECONDS, runTimeline, type DemoRunEvent, type RunSignal } from '../../../shared/demoRun.js'
import type { DemoStep } from '../../../shared/demoSteps.js'
import { groupStepsByUseCase, type DemoPlanUseCase } from '../../../shared/demoUseCases.js'
import { runTones } from '../../../shared/demoRunView.js'
import { CARD } from './demoUi.js'
import { toneClass } from './demoRunUi.js'
import { THEME_BORDER, THEME_TEXT } from './plan/planUi.js'

// The run's timeline in the presenter view (v1.569.0), opened from the thin bar
// under the header (v1.636.0). One bar on the wall clock from the run's start:
// how far the run is, a dot where the presenter moved to another step, an amber
// dot and a hatched stretch for a pause, and where the 10 and 5 minute signals
// fall. Under it the plan (every step as wide as its minutes, like Plan a
// Demo's Run Timeline) over what happened (the time on each step, each pause).

const HATCH = 'bg-[repeating-linear-gradient(45deg,rgba(245,158,11,0.6)_0_4px,transparent_4px_8px)]'
const STEP_DOT = 'bg-gray-900 dark:bg-white'
const PAUSE_DOT = 'bg-amber-500'
const FILL: Record<RunSignal | 'ok', string> = {
  ok: 'bg-[var(--color-primary-light,#2563eb)] dark:bg-[var(--color-primary-dark,#3b82f6)]',
  ten: 'bg-amber-500',
  five: 'bg-red-500',
}
const SIGNAL_MARK: Record<RunSignal, { line: string; text: string }> = {
  ten: { line: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' },
  five: { line: 'bg-red-500', text: 'text-red-600 dark:text-red-400' },
}
const LABEL = 'text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'

export function DemoRunTimeline({ startedAt, events, now, deadlineSeconds, signal, steps, useCases, skipped, index, onClose }: {
  startedAt: string
  events: readonly DemoRunEvent[]
  /** The clock's time, in milliseconds. */
  now: number
  /** When the demo should be over, in seconds from its start (runDeadlineSeconds()). */
  deadlineSeconds: number
  signal: RunSignal | null
  steps: readonly DemoStep[]
  useCases: readonly DemoPlanUseCase[]
  skipped: readonly string[]
  /** The step on screen. */
  index: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { spans, marks, total } = runTimeline({ startedAt, endedAt: null, state: { events: [...events] } }, new Date(now))
  // The bar is as long as the demo should take, or as long as it has taken once it runs over.
  const span = Math.max(deadlineSeconds, total, 60)
  const pct = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / span) * 100)).toFixed(2)}%`
  const stepChanges = marks.filter((m) => m.kind === 'step').length
  const pauses = marks.filter((m) => m.kind === 'pause').length
  const signals = (['ten', 'five'] as const).filter((s) => deadlineSeconds >= RUN_SIGNAL_SECONDS[s] * 2)
  const groups = groupStepsByUseCase(steps, useCases)
  const tones = runTones(groups)
  const tone = (useCase: DemoPlanUseCase | null) => toneClass(useCase ? tones.get(useCase.id) ?? 0 : 0)
  const plannedSeconds = steps.reduce((n, s) => n + s.durationMinutes * 60, 0)
  const title = (id: string | null) => steps.find((s) => s.id === id)?.title ?? ''

  return (
    <section aria-label={t('demos.run.timeline_title')} className={cn(CARD, 'px-4 py-2.5')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <ChartNoAxesGantt className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />{t('demos.run.timeline_title')}
          <span className="font-normal text-gray-500 dark:text-gray-400">
            {[t('demos.run.step_of', { n: index + 1, total: steps.length }), t('demos.run.timeline_step_changes', { count: stepChanges }), t('demos.run.timeline_pauses', { count: pauses })].join(' · ')}
          </span>
        </h2>
        <button type="button" onClick={onClose} title={t('demos.run.close_panel')} aria-label={t('demos.run.close_panel')} className="shrink-0 rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"><X className="h-4 w-4" /></button>
      </div>

      <div className={cn('relative mb-1 h-2.5 rounded-full bg-gray-200 dark:bg-gray-700', signals.length > 0 ? 'mt-6' : 'mt-3')} role="img" aria-label={t('demos.run.timeline_bar_label', { time: formatRunClock(total) })}>
        <div className={cn('absolute inset-y-0 left-0 rounded-full', FILL[signal ?? 'ok'])} style={{ width: pct(total) }} />
        {spans.filter((s) => s.kind === 'pause').map((s) => (
          <div key={`p${s.from}`} title={t('demos.run.timeline_paused_for', { time: formatRunClock(s.to - s.from) })} className={cn('absolute inset-y-0 rounded-sm bg-gray-200 dark:bg-gray-700')} style={{ left: pct(s.from), width: pct(s.to - s.from) }}>
            <div className={cn('h-full w-full rounded-sm', HATCH)} />
          </div>
        ))}
        {signals.map((s) => (
          <span key={s} className="absolute -top-5" style={{ left: pct(deadlineSeconds - RUN_SIGNAL_SECONDS[s]) }}>
            <span className={cn('absolute left-0 top-0 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold leading-none', SIGNAL_MARK[s].text)}>{t(`demos.run.timeline_${s}`)}</span>
            <span className={cn('absolute left-0 top-3 h-[18px] w-0.5', SIGNAL_MARK[s].line)} />
          </span>
        ))}
        {marks.filter((m) => m.kind !== 'resume').map((m, i) => (
          <span
            key={`${m.kind}${i}`} title={m.kind === 'step' ? `${title(m.stepId)} · ${formatRunClock(m.at)}` : t('demos.run.timeline_legend_pause')}
            className={cn('absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white dark:border-gray-800', m.kind === 'step' ? STEP_DOT : PAUSE_DOT)} style={{ left: pct(m.at) }}
          />
        ))}
        <span title={t('demos.run.timeline_now')} className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ring-2 ring-gray-900 dark:bg-gray-900 dark:ring-white" style={{ left: pct(total) }} />
      </div>

      <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
        <span className={LABEL}>{t('demos.run.timeline_planned')}</span>
        <div className="flex gap-1">
          {groups.map((g) => g.steps.map((s, j) => {
            const i = g.start + j
            return (
              <div
                key={s.id} title={[s.title, g.useCase?.title, t('demos.minutes', { count: s.durationMinutes })].filter(Boolean).join(' · ')} style={{ flex: `${s.durationMinutes * 60} 1 0` }}
                className={cn('flex min-w-0 flex-col justify-center rounded-md border-2 px-2 py-1 text-xs bg-[var(--run-head)]', tone(g.useCase), i === index ? THEME_BORDER : 'border-transparent', skipped.includes(s.id) && 'opacity-50')}
              >
                <span className={cn('truncate font-medium text-gray-900 dark:text-gray-100', skipped.includes(s.id) && 'line-through')}>{i + 1}. {s.title}</span>
                <span className="truncate text-gray-500 dark:text-gray-400">{t('demos.minutes', { count: s.durationMinutes })}</span>
              </div>
            )
          }))}
          {span > plannedSeconds && <div style={{ flex: `${span - plannedSeconds} 1 0` }} />}
        </div>

        <span className={LABEL}>{t('demos.run.timeline_actual')}</span>
        <div className="flex h-7 items-stretch gap-1">
          {spans.map((s, i) => {
            const prev = spans[i - 1]
            const last = i === spans.length - 1
            const time = formatRunClock(s.to - s.from)
            return (
              <span key={`${s.kind}${s.from}`} className="flex min-w-0 items-stretch gap-1" style={{ flex: `${s.to - s.from} 1 0` }}>
                {prev && <span className={cn('h-3 w-3 shrink-0 self-center rounded-full', s.kind === 'pause' || prev.kind === 'pause' ? PAUSE_DOT : STEP_DOT)} />}
                {s.kind === 'pause'
                  ? <span title={t('demos.run.timeline_paused_for', { time })} className={cn('flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden rounded-md px-1 text-[10px] font-semibold text-amber-800 dark:text-amber-200', HATCH)}><Pause className="h-3 w-3 shrink-0" /><span className="truncate">{time}</span></span>
                  : (
                    <span
                      title={[title(s.stepId), time].filter(Boolean).join(' · ')}
                      className={cn('flex min-w-0 flex-1 items-center overflow-hidden rounded-md px-2 text-xs', last ? cn('border-2 font-semibold', THEME_BORDER, THEME_TEXT) : 'bg-emerald-200/70 text-emerald-900 dark:bg-emerald-500/30 dark:text-emerald-100')}
                    >
                      <span className="truncate">{time}</span>
                    </span>
                  )}
              </span>
            )
          })}
          {span > total && <span style={{ flex: `${span - total} 1 0` }} />}
        </div>

        <span />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
          <span className="inline-flex items-center gap-1"><span className={cn('h-2.5 w-2.5 rounded-full', STEP_DOT)} />{t('demos.run.timeline_legend_step')}</span>
          <span className="inline-flex items-center gap-1"><span className={cn('h-2.5 w-2.5 rounded-full', PAUSE_DOT)} />{t('demos.run.timeline_legend_pause')}</span>
          {groups.filter((g, i) => groups.findIndex((o) => o.useCase === g.useCase) === i).map((g) => g.useCase && (
            <span key={g.useCase.id} className="inline-flex items-center gap-1"><span className={cn('h-2.5 w-2.5 rounded-sm bg-[var(--run-line)]', tone(g.useCase))} /><Goal className="h-3 w-3" />{g.useCase.title}</span>
          ))}
        </div>
      </div>
    </section>
  )
}
