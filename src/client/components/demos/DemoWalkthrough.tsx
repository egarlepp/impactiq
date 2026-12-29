import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, ChevronsDownUp, ChevronsUpDown, CircleCheck, Goal, ListChecks } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { CardBar } from '../ui/card-bar.js'
import { formatRunClock } from '../../../shared/demoRun.js'
import { readWalkthroughView, runTones, WALKTHROUGH_STORAGE_KEY, type WalkthroughView } from '../../../shared/demoRunView.js'
import type { DemoStep } from '../../../shared/demoSteps.js'
import { hasNamedGroup, type DemoPlanUseCase, type StepGroup } from '../../../shared/demoUseCases.js'
import { toneClass } from './demoRunUi.js'
import { THEME_FILL, THEME_SOFT } from './plan/planUi.js'

// Demo Walkthrough (v1.636.0): the plan's steps beside the step on screen, one
// colored box per use case with its minutes. The icon in its bar keeps every
// step open, or only the section being presented; then the next one opens as
// the presenter moves on, and a click on a folded one is a peek that ends with
// the next step. The choice is kept in the browser.

export function DemoWalkthrough({ groups, index, total, skipped, paused, secondsOn, onGo }: {
  groups: StepGroup<DemoStep, DemoPlanUseCase>[]
  /** The step on screen, counted through the whole plan. */
  index: number
  total: number
  skipped: readonly string[]
  paused: boolean
  secondsOn: (stepId: string) => number
  onGo: (index: number) => void
}) {
  const { t } = useTranslation()
  const [view, setView] = useState<WalkthroughView>(() => {
    try { return readWalkthroughView(window.localStorage.getItem(WALKTHROUGH_STORAGE_KEY)) } catch { return 'current' }
  })
  // The folded section being looked at, and the step it was opened on.
  const [peek, setPeek] = useState<{ start: number; from: number } | null>(null)
  const current = useRef<HTMLButtonElement | null>(null)
  useEffect(() => { current.current?.scrollIntoView({ block: 'nearest' }) }, [index, view])

  const flip = () => {
    const next: WalkthroughView = view === 'all' ? 'current' : 'all'
    setView(next)
    setPeek(null)
    try { window.localStorage.setItem(WALKTHROUGH_STORAGE_KEY, next) } catch { /* storage is off: the choice lasts until a reload */ }
  }

  const named = hasNamedGroup(groups)
  const tones = runTones(groups)
  const flipLabel = t(view === 'all' ? 'demos.run.walkthrough_current' : 'demos.run.walkthrough_all')

  const stepRow = (s: DemoStep, i: number) => {
    const isSkipped = skipped.includes(s.id)
    const seconds = secondsOn(s.id)
    const isDone = i < index && !isSkipped && seconds > 0
    const under = [seconds > 0 && i !== index ? formatRunClock(seconds) : '', isSkipped ? t('demos.run.skipped') : ''].filter(Boolean).join(' · ')
    return (
      <li key={s.id}>
        <button
          type="button" ref={i === index ? current : undefined} onClick={() => onGo(i)} disabled={paused} aria-current={i === index ? 'step' : undefined}
          className={cn(
            'flex min-h-10 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm leading-snug',
            i === index ? cn(THEME_SOFT, 'font-semibold text-gray-900 dark:text-gray-100') : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-gray-100',
          )}
        >
          <span className={cn(
            'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
            i === index ? THEME_FILL : isDone ? 'bg-emerald-700 text-white dark:bg-emerald-600' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
          )}>
            {isDone ? <Check className="h-3.5 w-3.5" aria-label={t('demos.run.done')} /> : i + 1}
          </span>
          <span className={cn('min-w-0 flex-1 break-words', isSkipped && 'line-through opacity-70')}>
            {s.title}
            {under && <span className="block text-xs font-normal tabular-nums text-gray-500 dark:text-gray-400">{under}</span>}
          </span>
          <span className="shrink-0 text-xs font-normal text-gray-500 dark:text-gray-400">{t('demos.minutes', { count: s.durationMinutes })}</span>
        </button>
      </li>
    )
  }

  return (
    <nav aria-label={t('demos.run.walkthrough_title')} className="flex max-h-full min-h-0 flex-col overflow-hidden rounded-xl bg-white dark:bg-gray-800">
      <CardBar pad="none" className="shrink-0 flex-nowrap rounded-none">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold"><ListChecks className="theme-icon h-4 w-4 shrink-0" /><span className="truncate">{t('demos.run.walkthrough_title')}</span></h2>
        <span className="flex shrink-0 items-center gap-1">
          <span className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.walkthrough_at', { n: index + 1, total })}</span>
          {named && (
            <button type="button" onClick={flip} aria-pressed={view === 'all'} title={flipLabel} aria-label={flipLabel} className="-mr-2 grid h-8 w-8 place-items-center rounded-md hover:bg-black/10 dark:hover:bg-white/15">
              {view === 'all' ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
            </button>
          )}
        </span>
      </CardBar>
      <div className={cn('flex min-h-0 flex-col gap-2.5 overflow-y-auto p-2.5', paused && 'opacity-60')}>
        {!named ? <ol>{groups.flatMap((g) => g.steps.map((s, j) => stepRow(s, g.start + j)))}</ol> : groups.map((g) => {
          const last = g.start + g.steps.length - 1
          const now = index >= g.start && index <= last
          const open = view === 'all' || now || (peek?.start === g.start && peek.from === index)
          const done = last < index
          const canFold = view === 'current' && !now
          const minutes = g.steps.reduce((n, s) => n + s.durationMinutes, 0)
          const Icon = done ? CircleCheck : g.useCase ? Goal : ListChecks
          const goal = g.useCase?.goal.trim()
          return (
            <section key={g.start} className={cn('shrink-0 overflow-hidden rounded-lg border border-[var(--run-line)]', toneClass(g.useCase ? tones.get(g.useCase.id) ?? 0 : 0))}>
              <h3>
                <button
                  type="button" aria-expanded={open} aria-disabled={!canFold} title={goal ? t('demos.use_case.goal_line', { goal }) : undefined}
                  onClick={() => { if (canFold) setPeek(open ? null : { start: g.start, from: index }) }}
                  className={cn('flex min-h-9 w-full items-center gap-2 bg-[var(--run-head)] px-2.5 py-1.5 text-left text-[13px] font-bold leading-snug text-gray-900 dark:text-gray-100', !canFold && 'cursor-default')}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', done && 'text-emerald-700 dark:text-emerald-300')} aria-label={done ? t('demos.run.done') : undefined} />
                  <span className="min-w-0 flex-1 break-words">{g.useCase ? g.useCase.title : t('demos.use_case.other_steps')}</span>
                  <span className="shrink-0 font-normal">{t('demos.minutes', { count: minutes })}</span>
                  {canFold && <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />}
                </button>
              </h3>
              {open && <ol className="p-1">{g.steps.map((s, j) => stepRow(s, g.start + j))}</ol>}
            </section>
          )
        })}
      </div>
    </nav>
  )
}
