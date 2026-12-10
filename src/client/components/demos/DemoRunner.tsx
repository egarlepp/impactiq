import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlarmClock, AlertCircle, AppWindow, ArrowLeft, ArrowRight, BookOpenText, Check, ChevronDown, Clock, Eye, EyeOff, Flag, Gem, HelpCircle, Keyboard, Lightbulb,
  ListChecks, Maximize2, MessageCircleQuestion, MessagesSquare, Pause, PictureInPicture2, Play, Presentation, SkipForward, StickyNote, Target, X,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { isRunPopOut, runPopOutUrl, runWindowAlive, runWindowName, RUN_WINDOW_BEAT_MS } from '../../lib/demoRunWindow.js'
import { cn } from '../../lib/utils.js'
import { Button, buttonVariants } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import { ScriptPlanPills } from './DemoScriptMarks.js'
import { groupStepsByUseCase, hasNamedGroup, scriptHasContent, scriptQuestionsAtStep, type DemoUseCaseScript } from '../../../shared/demoUseCases.js'
import { askedAtStep } from '../../../shared/demoQuestionLinks.js'
import { UseCaseGroupHead } from './UseCaseGroupHead.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import type { DemoStep } from '../../../shared/demoSteps.js'
import {
  cleanRunState, DEMO_RUN_EVENTS_MAX, DEMO_RUN_STEP_NOTE_MAX, formatRunClock, runDeadlineSeconds, runElapsedSeconds, runPace, runPausedSeconds, runSignal,
  type DemoRun, type DemoRunEvent, type DemoRunRescue, type DemoRunState, type DemoRunView, type RunPace, type RunSignal,
} from '../../../shared/demoRun.js'
import type { RunPanelKey } from '../../../shared/demoRunPanels.js'
import { CARD, ERROR_BOX, MUTED_PILL, OK_PILL, ProductPill, WARN_PILL } from './demoUi.js'
import { DemoRunAttendees } from './DemoRunAttendees.js'
import { DemoRunTimeline } from './DemoRunTimeline.js'
import { RunDock, RunPanelBody, RunPanelCard, runPanelId, ScriptQuestions, ScriptStories, ScriptValues, usePinnedPanels } from './DemoRunTools.js'
import { DemoStartFacts } from './DemoStartFacts.js'
import { THEME_FILL, THEME_SOFT } from './plan/planUi.js'
import { useFloatingWindow, useRunAutosave, useRunChannel, useStepClock, type RunSaveState } from './useDemoRun.js'

// The presenter view (docs/demos.md, phase 4): the owner starts the demo and
// walks its plan one step at a time, with the clock, a note per step and the
// answers to reach for (Rescue Me, objections, competitors, discovery) beside
// it. Everything is saved as it changes, so closing the page loses nothing and
// opening it again picks up on the same step. No AI call anywhere on it.
//
// It can also sit in its own browser window (two or more monitors) or show a
// small floating window over the screen being shared (one monitor); see
// lib/demoRunWindow.ts. Only one window presents a demo at a time: while its
// own window is open, the page that opened it steps aside.
//
// v1.568.0, delivery mode: while a demo runs the view sits on a dark stage in
// the theme color, so it never reads as one more page of the app, and the step
// card carries the script of the step's use case (value statements, stories,
// questions to ask) as folds that start closed.
//
// v1.569.0, the presenter's tools: the answers to reach for are panels on an
// icon dock (DemoRunTools.tsx), pinned beside the step or opened as a drawer;
// above the step sit the run's timeline (DemoRunTimeline.tsx) and who is on the
// call (DemoRunAttendees.tsx); and with 10 and 5 minutes left the stage's frame
// turns amber, then red, with a line saying what is still to show.

const LABEL = 'text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const PACE: Record<RunPace, string> = {
  ok: 'text-gray-900 dark:text-gray-100',
  close: 'text-amber-600 dark:text-amber-400',
  over: 'text-red-600 dark:text-red-400',
}
const STEP_PACE: Record<RunPace, string> = {
  ok: 'text-gray-500 dark:text-gray-400',
  close: 'text-amber-600 dark:text-amber-400',
  over: 'text-red-600 dark:text-red-400',
}
// The stage: the theme color mixed into near-black, the same in light and dark mode but for the mix.
const STAGE_BG = 'bg-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_22%,#0b1220)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_14%,#030712)]'
const STAGE_PACE: Record<RunPace, string> = { ok: 'text-white', close: 'text-amber-300', over: 'text-red-300' }
const STAGE_GHOST = 'text-white/85 hover:bg-white/10 hover:text-white dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-white'
const STAGE_OUTLINE = 'border-white/30 text-white hover:bg-white/10 dark:border-white/30 dark:text-white dark:hover:bg-white/10 dark:hover:text-white'

type ScriptPart = 'value' | 'story' | 'ask'
const SCRIPT_TONE: Record<ScriptPart, { box: string; head: string; sub: string }> = {
  value: { box: 'border-sky-200 bg-sky-50/60 dark:border-sky-800 dark:bg-sky-950/30', head: 'text-sky-900 dark:text-sky-100', sub: 'text-sky-700 dark:text-sky-300' },
  story: { box: 'border-violet-200 bg-violet-50/60 dark:border-violet-800 dark:bg-violet-950/30', head: 'text-violet-900 dark:text-violet-100', sub: 'text-violet-700 dark:text-violet-300' },
  ask: { box: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30', head: 'text-emerald-900 dark:text-emerald-100', sub: 'text-emerald-700 dark:text-emerald-300' },
}
const KBD = 'inline-flex min-w-6 items-center justify-center rounded border border-gray-300 bg-gray-50 px-1.5 py-0.5 font-mono text-[11px] text-gray-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200'

// The frame around the stage, and around the floating window, once a time signal shows.
const SIGNAL_RING: Record<RunSignal, string> = { ten: 'ring-4 ring-amber-400', five: 'ring-4 ring-red-500' }
const SIGNAL_BORDER: Record<RunSignal, string> = { ten: 'border-4 border-amber-400', five: 'border-4 border-red-500' }
const SIGNAL_BANNER: Record<RunSignal, string> = {
  ten: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100',
  five: 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100',
}

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ['→', 'J'], label: 'next' },
  { keys: ['←', 'K'], label: 'prev' },
  { keys: ['S'], label: 'skip' },
  { keys: ['P'], label: 'pause' },
  { keys: ['H', 'Esc'], label: 'hide' },
  { keys: ['/'], label: 'rescue' },
  { keys: ['N'], label: 'notes' },
  { keys: ['?'], label: 'help' },
]

// The privacy key's state, kept for the tab so a reload doesn't bring the notes back on screen.
const hiddenKey = (demoId: string) => `impactiq.demoRun.hidden.${demoId}`
function readHidden(demoId: string): boolean {
  try { return window.sessionStorage.getItem(hiddenKey(demoId)) === '1' } catch { return false }
}
function writeHidden(demoId: string, hidden: boolean): void {
  try {
    if (hidden) window.sessionStorage.setItem(hiddenKey(demoId), '1')
    else window.sessionStorage.removeItem(hiddenKey(demoId))
  } catch { /* storage is off: the state lasts until a reload */ }
}

/** What the privacy key puts over the presenter view: nothing about the demo, only the way back. */
function PrivacyScreen({ onShow, mini = false }: { onShow: () => void; mini?: boolean }) {
  const { t } = useTranslation()
  return (
    <div role="dialog" aria-modal="true" aria-label={t('demos.run.hidden_title')} className={cn('z-[100] flex flex-col items-center justify-center gap-3 bg-gray-100 p-4 text-center dark:bg-gray-950', mini ? 'h-screen' : 'fixed inset-0')}>
      <EyeOff className={cn('text-gray-400 dark:text-gray-600', mini ? 'h-6 w-6' : 'h-10 w-10')} />
      <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.hidden_title')}</p>
      <Button size="sm" variant="outline" autoFocus onClick={onShow} title={t('demos.run.show_hint')}><Eye className="h-3.5 w-3.5" />{t('demos.run.show')}</Button>
    </div>
  )
}

function isTyping(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null
  if (!el) return false
  // A ticked box (who is on the call) is not a field: the step keys keep working after a click on one.
  if (el instanceof HTMLInputElement && ['checkbox', 'radio', 'button'].includes(el.type)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

export function DemoRunner({ demoId }: { demoId: string }) {
  const { t } = useTranslation()
  const [demo, setDemo] = useState<DemoDetail | null>(null)
  const [view, setView] = useState<DemoRunView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const ownWindow = isRunPopOut(search)
  // Whether the demo is being presented in its own window, opened from this page or found already open.
  const [elsewhere, setElsewhere] = useState(false)
  const [reload, setReload] = useState(0)
  const lastHeard = useRef<number | null>(null)
  const opened = useRef<Window | null>(null)

  const comeBack = useCallback(() => {
    lastHeard.current = null
    opened.current = null
    setElsewhere(false)
    // What the other window saved is read again before presenting here.
    setReload((n) => n + 1)
  }, [])

  const post = useRunChannel(demoId, (message) => {
    if (ownWindow) { if (message === 'who') post('here'); return }
    if (message === 'here') { lastHeard.current = Date.now(); setElsewhere(true) }
    else if (message === 'closed') comeBack()
    else if (message === 'ended') { post('ack'); setElsewhere(false); navigate(`/demos/${demoId}?tab=review`) }
  })

  useEffect(() => {
    if (!ownWindow) { post('who'); return }
    post('here')
    const beat = window.setInterval(() => post('here'), RUN_WINDOW_BEAT_MS)
    const leaving = () => post('closed')
    window.addEventListener('pagehide', leaving)
    return () => { window.clearInterval(beat); window.removeEventListener('pagehide', leaving) }
  }, [ownWindow, post])

  // The other window closed, or went quiet (it crashed or lost its page): present here again.
  useEffect(() => {
    if (!elsewhere) return
    const watch = window.setInterval(() => {
      if (opened.current?.closed || !runWindowAlive(lastHeard.current, Date.now())) comeBack()
    }, 1000)
    return () => window.clearInterval(watch)
  }, [elsewhere, comeBack])

  /**
   * Opens the presenter view in its own window. The window has to open inside the click, so it opens empty and is
   * sent to the demo once this page has saved what it holds. False when the browser blocked it.
   */
  const openOwnWindow = useCallback((saveFirst: () => Promise<void>): boolean => {
    const win = window.open('about:blank', runWindowName(demoId), 'popup,width=1280,height=860')
    if (!win) return false
    opened.current = win
    void saveFirst().then(() => {
      win.location.href = runPopOutUrl(demoId)
      // Leave the new window time to load before its silence counts.
      lastHeard.current = Date.now() + 10_000
      setElsewhere(true)
    })
    return true
  }, [demoId])

  const presentHere = () => {
    post('takeover')
    // A window that does not answer is closed from here, where this page opened it.
    window.setTimeout(() => { if (opened.current && !opened.current.closed) { opened.current.close(); comeBack() } }, 1500)
  }

  useEffect(() => {
    let cancelled = false
    setDemo(null)
    setView(null)
    setError(null)
    const base = `/api/demos/${encodeURIComponent(demoId)}`
    void Promise.all([api.get<DemoDetail>(base), api.get<DemoRunView>(`${base}/run`)]).then(([d, r]) => {
      if (cancelled) return
      if (d.data && r.data) { setDemo(d.data); setView(r.data) }
      else setError(d.error ?? r.error ?? 'errors.network')
    })
    return () => { cancelled = true }
  }, [demoId, reload])

  const start = async () => {
    setStarting(true)
    const res = await api.post<DemoRun>(`/api/demos/${encodeURIComponent(demoId)}/run/start`, {})
    setStarting(false)
    if (res.data) setView((v) => (v ? { ...v, run: res.data } : v))
    else setError(res.error ?? 'errors.network')
  }

  if (error) return <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error === 'errors.not_found' ? 'demos.not_found' : error, { defaultValue: error })}</span></div>
  if (!demo || !view) return <div className="flex justify-center p-10"><Spinner /></div>
  // Only its presenter runs a demo; everyone else reads it.
  if (!demo.isOwner) return <Navigate to={`/demos/${demo.id}`} replace />
  if (view.run?.endedAt || demo.status === 'completed' || demo.status === 'abandoned') return <Navigate to={`/demos/${demo.id}?tab=review`} replace />

  if (elsewhere && !ownWindow) {
    return (
      <div className={cn(CARD, 'mx-auto flex max-w-xl flex-col items-center gap-3 py-8 text-center')}>
        <AppWindow className="h-8 w-8 text-indigo-600 dark:text-indigo-400" />
        <p className={LABEL}>{t('demos.run.kicker')}</p>
        <h2 className="break-words text-lg font-semibold text-gray-900 dark:text-gray-100">{t('demos.run.elsewhere_title')}</h2>
        <p className="text-sm text-gray-600 dark:text-gray-300">{t('demos.run.elsewhere_body')}</p>
        <div className="flex flex-wrap justify-center gap-2">
          {opened.current && <Button size="sm" variant="outline" onClick={() => opened.current?.focus()}><AppWindow className="h-3.5 w-3.5" />{t('demos.run.show_window')}</Button>}
          <Button size="sm" onClick={presentHere}><Presentation className="h-3.5 w-3.5" />{t('demos.run.present_here')}</Button>
        </div>
      </div>
    )
  }

  if (!view.run) {
    return (
      <div className={cn(CARD, 'mx-auto flex max-w-xl flex-col items-center gap-3 py-8 text-center')}>
        <Presentation className="h-8 w-8 text-indigo-600 dark:text-indigo-400" />
        <p className={LABEL}>{t('demos.run.kicker')}</p>
        <h2 className="break-words text-lg font-semibold text-gray-900 dark:text-gray-100">{demo.title}</h2>
        <div className="flex flex-wrap justify-center gap-1">
          {demo.products.map((p) => <ProductPill key={p.id} product={p} />)}
          <span className={OK_PILL}><ListChecks className="h-3 w-3" />{t('demos.plan.steps_minutes', { count: demo.plan.steps.length, minutes: demo.plan.plannedMinutes })}</span>
          <ScriptPlanPills plan={demo.plan} />
        </div>
        <DemoStartFacts demo={demo} />
        {demo.plan.steps.length === 0
          ? <div className={cn(ERROR_BOX, 'text-left')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.run.no_steps')}</span></div>
          : <p className="text-sm text-gray-600 dark:text-gray-300">{t('demos.run.ready_body')}</p>}
        <div className="flex flex-wrap justify-center gap-2">
          <Link to={`/demos/${demo.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}><ArrowLeft className="h-3.5 w-3.5" />{t('demos.run.back_to_demo')}</Link>
          {demo.plan.steps.length > 0 && <Button size="sm" disabled={starting} onClick={() => void start()}><Play className="h-3.5 w-3.5" />{t('demos.run.start')}</Button>}
        </div>
      </div>
    )
  }
  if (demo.plan.steps.length === 0) return <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.run.no_steps')}</span></div>
  return <Running key={`${demo.id}:${reload}`} demo={demo} initial={view.run} rescue={view.rescue} docs={view.docs} ask={view.ask} scripts={view.scripts ?? []} ownWindow={ownWindow} openOwnWindow={openOwnWindow} />
}

function SaveIndicator({ state }: { state: RunSaveState }) {
  const { t } = useTranslation()
  if (state === 'idle') return null
  return (
    <span role="status" className={cn('text-xs', state === 'error' ? 'text-red-300' : 'text-white/60')}>
      {t(state === 'saving' ? 'demos.run.saving' : state === 'saved' ? 'demos.run.saved' : 'demos.run.save_failed')}
    </span>
  )
}

function StepBody({ step }: { step: DemoStep }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      {step.why && (
        <div className="flex gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
          <p><span className="font-semibold">{t('demos.run.why')}: </span>{step.why}</p>
        </div>
      )}
      {step.talkTrack.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className={LABEL}>{t('demos.sheet.say')}</h3>
          {step.talkTrack.map((line, i) => <p key={i} className="text-[17px] leading-relaxed text-gray-900 dark:text-gray-100">{line}</p>)}
        </section>
      )}
      {step.doSteps.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className={LABEL}>{t('demos.sheet.do')}</h3>
          <ol className="flex flex-col gap-2">
            {step.doSteps.map((d, i) => (
              <li key={i} className="flex gap-3 rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-900">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-200">{i + 1}</span>
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 dark:text-gray-100">{d.action}</p>
                  {d.nav && <p className="text-gray-500 dark:text-gray-400">{d.nav}</p>}
                  {d.tip && <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{d.tip}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {step.keyPoints.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className={LABEL}>{t('demos.sheet.land')}</h3>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {step.keyPoints.map((p, i) => (
              <li key={i} className="flex gap-2 text-sm text-gray-800 dark:text-gray-200"><Target className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />{p}</li>
            ))}
          </ul>
        </section>
      )}
      {step.checkIn && (
        <div className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          <MessageCircleQuestion className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p><span className="font-semibold">{t('demos.sheet.check_in')}: </span><span className="italic">{step.checkIn}</span></p>
        </div>
      )}
    </div>
  )
}

/** One fold of the script on the step card: closed it is a single line saying what is inside. */
function ScriptFold({ part, icon: Icon, title, summary, open, onToggle, children }: {
  part: ScriptPart
  icon: ComponentType<{ className?: string }>
  title: string
  summary: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  const tone = SCRIPT_TONE[part]
  return (
    <div className={cn('rounded-lg border px-3 py-2', tone.box)}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center justify-between gap-2 text-left">
        <span className={cn('flex min-w-0 items-center gap-2 text-sm font-semibold', tone.head)}>
          <Icon className="h-4 w-4 shrink-0" />{title}
          <span className={cn('min-w-0 truncate font-normal', tone.sub)}>{summary}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', tone.sub, open && 'rotate-180')} />
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  )
}

/** What the step's use case picked to say (v1.568.0): value statements, stories and questions to ask. */
function StepScript({ script, questions, open, onToggle }: {
  script: DemoUseCaseScript | null
  /** What to ask at this step: the use case's questions, then the ones tied to the step itself (Ask During, v1.584.0). */
  questions: readonly { id: string; question: string; linked?: boolean }[]
  open: Record<ScriptPart, boolean>
  onToggle: (part: ScriptPart) => void
}) {
  const { t } = useTranslation()
  const values = script?.values ?? []
  const stories = script?.stories ?? []
  if (values.length === 0 && stories.length === 0 && questions.length === 0) return null
  return (
    <section aria-label={t('demos.run.script_label')} className="mt-4 flex flex-col gap-2">
      {values.length > 0 && (
        <ScriptFold part="value" icon={Gem} title={t('demos.use_case.value')} summary={String(values.length)} open={open.value} onToggle={() => onToggle('value')}>
          <ScriptValues values={values} />
        </ScriptFold>
      )}
      {stories.length > 0 && (
        <ScriptFold
          part="story" icon={BookOpenText} title={t('demos.use_case.story')} open={open.story} onToggle={() => onToggle('story')}
          summary={stories.length > 1 ? `${stories[0]!.title} +${stories.length - 1}` : stories[0]!.title}
        >
          <ScriptStories stories={stories} wide />
        </ScriptFold>
      )}
      {questions.length > 0 && (
        <ScriptFold part="ask" icon={MessagesSquare} title={t('demos.run.script_ask')} summary={String(questions.length)} open={open.ask} onToggle={() => onToggle('ask')}>
          <ScriptQuestions questions={questions} />
        </ScriptFold>
      )}
    </section>
  )
}

/** The floating window's content: the current step and the clock, small enough to sit over the screen being shared. */
function MiniRunner({ title, step, index, total, nextTitle, elapsed, targetMinutes, stepSeconds, paused, busy, signal, onPrev, onNext, onSkip, onPause, onFull }: {
  title: string
  step: DemoStep
  index: number
  total: number
  nextTitle: string | null
  elapsed: number
  targetMinutes: number
  stepSeconds: number
  paused: boolean
  busy: boolean
  /** The time signal showing, so this window's border matches the stage's frame. */
  signal: RunSignal | null
  onPrev: () => void
  onNext: () => void
  onSkip: () => void
  onPause: () => void
  onFull: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className={cn('flex h-screen flex-col gap-2 p-2 text-gray-900 dark:text-gray-100', signal && SIGNAL_BORDER[signal])}>
      <div className={cn(CARD, 'flex items-center justify-between gap-2 p-2')}>
        <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold"><Presentation className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="truncate">{title}</span></p>
        <span className={cn('shrink-0 font-mono text-base font-semibold tabular-nums', paused ? PACE.close : PACE[runPace(elapsed, targetMinutes)])}>
          {formatRunClock(elapsed)}<span className="ml-1 font-sans text-[11px] font-normal text-gray-500 dark:text-gray-400">/ {t('demos.minutes', { count: targetMinutes })}</span>
        </span>
      </div>
      <div className="h-1 shrink-0 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={index + 1} aria-label={t('demos.run.step_of', { n: index + 1, total })}>
        <div className="h-full bg-indigo-600 dark:bg-indigo-400" style={{ width: `${((index + 1) / total) * 100}%` }} />
      </div>
      <div className={cn(CARD, 'flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3')}>
        <p className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span>{t('demos.run.step_of', { n: index + 1, total })}</span>
          <span className={cn('inline-flex items-center gap-1 tabular-nums', STEP_PACE[runPace(stepSeconds, step.durationMinutes)])}><Clock className="h-3 w-3" />{formatRunClock(stepSeconds)} / {formatRunClock(step.durationMinutes * 60)}</span>
        </p>
        <h2 className="break-words text-base font-semibold">{step.title}</h2>
        {paused && <p role="status" className="flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"><Pause className="h-3.5 w-3.5 shrink-0" />{t('demos.run.mini_paused')}</p>}
        {step.talkTrack.map((line, i) => <p key={i} className="text-sm leading-snug">{line}</p>)}
        {step.keyPoints.length > 0 && (
          <ul className="flex flex-col gap-1">
            {step.keyPoints.map((point, i) => <li key={i} className="flex gap-1.5 text-xs text-gray-700 dark:text-gray-300"><Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />{point}</li>)}
          </ul>
        )}
        {step.checkIn && <p className="flex gap-1.5 text-xs italic text-emerald-800 dark:text-emerald-200"><MessageCircleQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />{step.checkIn}</p>}
      </div>
      <p className="truncate px-1 text-xs text-gray-500 dark:text-gray-400">{nextTitle ? t('demos.run.next', { title: nextTitle }) : t('demos.run.mini_last')}</p>
      <div className="flex shrink-0 items-center justify-between gap-1">
        <span className="flex gap-1">
          <Button size="sm" variant="outline" disabled={paused || index === 0} onClick={onPrev} title={t('demos.run.back')} aria-label={t('demos.run.back')}><ArrowLeft className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant={paused ? 'default' : 'outline'} disabled={busy} onClick={onPause} title={t(paused ? 'demos.run.resume' : 'demos.run.pause')} aria-label={t(paused ? 'demos.run.resume' : 'demos.run.pause')}>{paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}</Button>
          <Button size="sm" variant="ghost" onClick={onFull} title={t('demos.run.mini_full_hint')} aria-label={t('demos.run.mini_full')}><Maximize2 className="h-3.5 w-3.5" /></Button>
        </span>
        <span className="flex gap-1">
          {nextTitle && <Button size="sm" variant="ghost" disabled={paused} onClick={onSkip}><SkipForward className="h-3.5 w-3.5" />{t('demos.run.skip')}</Button>}
          {nextTitle && <Button size="sm" disabled={paused} onClick={onNext}><ArrowRight className="h-3.5 w-3.5" />{t('demos.run.mini_next')}</Button>}
        </span>
      </div>
    </div>
  )
}

function Running({ demo, initial, rescue, docs, ask, scripts, ownWindow, openOwnWindow }: {
  demo: DemoDetail
  initial: DemoRun
  rescue: DemoRunRescue[]
  /** Copied documentation covers the demo's products. */
  docs: boolean
  /** The presenter can ask the AI Assistant in Rescue Me. */
  ask: boolean
  /** What each use case picked to say, shown on the step card. */
  scripts: DemoUseCaseScript[]
  /** This is the presenter view's own window (no sidebar or header around it). */
  ownWindow: boolean
  /** Opens that window once `saveFirst` has finished; false when the browser blocked it. */
  openOwnWindow: (saveFirst: () => Promise<void>) => boolean
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const steps = demo.plan.steps
  // The steps under their use cases (v1.567.0); the order and the numbering are the plan's own.
  const stepGroups = useMemo(() => groupStepsByUseCase(steps, demo.useCases), [steps, demo.useCases])
  const groupedSteps = hasNamedGroup(stepGroups)
  const stepUseCase = (id: string | null | undefined) => (id ? demo.useCases.find((u) => u.id === id) ?? null : null)
  const base = `/api/demos/${encodeURIComponent(demo.id)}/run`
  const { save, flush, state: saveState } = useRunAutosave(demo.id)
  const [run, setRun] = useState<DemoRun>(initial)
  const start = useMemo<DemoRunState>(() => cleanRunState(initial.state), [initial])
  // The step the run was left on, when the plan still has it; else the first.
  const [index, setIndex] = useState(() => Math.max(0, steps.findIndex((s) => s.id === start.currentStepId)))
  const [skipped, setSkipped] = useState<string[]>(start.skippedStepIds)
  const [notes, setNotes] = useState<Record<string, string>>(start.stepNotes)
  const [mentioned, setMentioned] = useState<string[]>(start.competitorIds)
  // The dock: the pinned panels are the presenter's own (kept in the browser); one other panel can be open as a drawer.
  const { pinned, toggle: togglePin } = usePinnedPanels()
  const [drawer, setDrawer] = useState<RunPanelKey | null>(null)
  // The run's timeline. The server records the same moments at its own clock; these are for the screen until a reload.
  const [events, setEvents] = useState<DemoRunEvent[]>(start.events)
  const addEvent = useCallback((kind: DemoRunEvent['kind'], stepId?: string) => {
    setEvents((prev) => (prev.length >= DEMO_RUN_EVENTS_MAX ? prev : [...prev, { at: new Date().toISOString(), kind, ...(stepId ? { stepId } : {}) }]))
  }, [])
  const [absent, setAbsent] = useState<string[]>(start.absentPeople)
  // The time signal the presenter closed; the 5 minute one comes back after the 10 minute one was closed.
  const [signalClosed, setSignalClosed] = useState<RunSignal | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  // The script folds and the notes start closed and keep their state from step to step.
  const [scriptOpen, setScriptOpen] = useState<Record<ScriptPart, boolean>>({ value: false, story: false, ask: false })
  const [notesOpen, setNotesOpen] = useState(false)
  // The privacy key: the presenter view (and the floating window) is covered until it is pressed again.
  const [hidden, setHiddenState] = useState(() => readHidden(demo.id))
  const setHidden = useCallback((next: boolean) => {
    writeHidden(demo.id, next)
    setHiddenState(next)
    // Leave the field being typed in, so the next key press is not typed behind the cover.
    if (next && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [demo.id])
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const rescueInput = useRef<HTMLInputElement | null>(null)
  const notesRef = useRef<HTMLTextAreaElement | null>(null)

  const step = steps[index] ?? steps[0]!
  const paused = !!run.pausedAt
  const clock = useStepClock(start.stepSeconds, step.id, paused)
  const { commit, switchTo, tick } = clock
  const floating = useFloatingWindow(demo.title)
  const nowDate = new Date(clock.now)
  const elapsed = runElapsedSeconds(run, nowDate)
  const thisPause = run.pausedAt ? Math.max(0, runPausedSeconds(run, nowDate) - run.pausedSeconds) : 0
  const targetMinutes = useMemo(() => steps.filter((s) => !skipped.includes(s.id)).reduce((n, s) => n + s.durationMinutes, 0), [steps, skipped])
  const several = demo.products.length > 1
  const productName = useMemo(() => new Map(demo.products.map((p) => [p.id, p.name])), [demo.products])

  // The step the presenter opened on is where the run is, even before they move.
  useEffect(() => {
    if (start.currentStepId !== step.id) { save({ currentStepId: step.id }); addEvent('step', step.id) }
    // Only on opening the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Bank the running step time every 30 seconds, so a closed tab loses at most that.
  useEffect(() => {
    const timer = window.setInterval(() => { if (!paused) save({ stepSeconds: commit() }) }, 30_000)
    return () => window.clearInterval(timer)
  }, [commit, paused, save])

  const act = useCallback(async (action: 'pause' | 'resume' | 'end'): Promise<DemoRun | null> => {
    setBusy(true)
    setActionError(null)
    const res = await api.post<DemoRun>(`${base}/${action}`, {})
    setBusy(false)
    if (!res.data) { setActionError(res.error ?? 'errors.network'); return null }
    setRun(res.data)
    if (action !== 'end') addEvent(action)
    return res.data
  }, [addEvent, base])

  const togglePause = useCallback(async () => {
    if (busy) return
    // Bank the step time before pausing, so nothing is lost if the page is closed while paused.
    if (!paused) { save({ stepSeconds: commit() }, true); await flush() }
    await act(paused ? 'resume' : 'pause')
  }, [act, busy, commit, flush, paused, save])

  const goTo = useCallback((next: number, skip = false) => {
    if (paused || next < 0 || next >= steps.length || next === index) return
    const target = steps[next]!.id
    // Skipping marks the step being left; going to a step means it is being shown, so it is no longer skipped.
    const nextSkipped = (skip ? [...new Set([...skipped, step.id])] : skipped).filter((id) => id !== target)
    setSkipped(nextSkipped)
    setIndex(next)
    save({ currentStepId: target, stepSeconds: switchTo(target), skippedStepIds: nextSkipped }, true)
    addEvent('step', target)
    document.getElementById('demo-run-step')?.scrollIntoView({ block: 'start' })
  }, [addEvent, index, paused, save, skipped, step.id, steps, switchTo])

  const saveAll = useCallback(async () => {
    save({ stepSeconds: commit(), currentStepId: step.id }, true)
    await flush()
  }, [commit, flush, save, step.id])

  // In its own window: the page that opened it can ask for the demo back, and shows the review once it ends.
  const closeTimer = useRef<number | null>(null)
  const post = useRunChannel(demo.id, (message) => {
    if (!ownWindow) return
    if (message === 'takeover') void saveAll().then(() => { post('closed'); window.close() })
    else if (message === 'ack' && closeTimer.current !== null) window.close()
  })
  useEffect(() => () => { if (closeTimer.current !== null) window.clearTimeout(closeTimer.current) }, [])

  const endDemo = useCallback(async () => {
    if (busy || !window.confirm(t('demos.run.end_confirm'))) return
    await saveAll()
    if (!(await act('end'))) return
    floating.close()
    const review = `/demos/${demo.id}?tab=review`
    if (!ownWindow) { navigate(review); return }
    // The page that opened this window shows the review and this window closes; with nobody listening, it shows it here.
    post('ended')
    closeTimer.current = window.setTimeout(() => { closeTimer.current = null; navigate(review) }, 800)
  }, [act, busy, demo.id, floating, navigate, ownWindow, post, saveAll, t])

  const popOut = () => {
    floating.close()
    if (!openOwnWindow(saveAll)) setActionError('demos.run.popup_blocked')
  }

  const toggleFloating = async () => {
    if (floating.win) { floating.close(); return }
    setActionError(null)
    if (!(await floating.open())) setActionError('demos.run.floating_failed')
  }

  const toggleMentioned = (id: string) => {
    const next = mentioned.includes(id) ? mentioned.filter((m) => m !== id) : [...mentioned, id]
    setMentioned(next)
    save({ competitorIds: next })
  }

  const toggleAbsent = (key: string) => {
    const next = absent.includes(key) ? absent.filter((k) => k !== key) : [...absent, key]
    setAbsent(next)
    save({ absentPeople: next })
  }

  // A pinned panel's icon brings its card into view; any other icon opens or closes that panel's drawer.
  const pickPanel = useCallback((panel: RunPanelKey) => {
    if (pinned.includes(panel)) { setDrawer(null); document.getElementById(runPanelId(panel))?.scrollIntoView({ block: 'nearest' }); return }
    setDrawer((d) => (d === panel ? null : panel))
  }, [pinned])
  const pinPanel = (panel: RunPanelKey) => { togglePin(panel); setDrawer(null) }

  // The floating window has the step keys only: the help, Rescue Me and the notes are on the page.
  const onKey = useCallback((e: KeyboardEvent, mini: boolean) => {
    if (helpOpen || e.altKey || e.ctrlKey || e.metaKey) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    // While hidden, only the way back works: nothing changes on a screen the presenter can't see.
    if (hidden) {
      if (k === 'h' || k === 'Escape') { e.preventDefault(); setHidden(false) }
      return
    }
    // Esc closes an open drawer first. With none open it hides from anywhere, a field being typed in included; H only outside one.
    if (k === 'Escape') { e.preventDefault(); if (drawer && !mini) setDrawer(null); else setHidden(true); return }
    if (!mini && isTyping(e.target)) return
    if (k === 'h') { setHidden(true); return }
    if (k === 'p') { void togglePause(); return }
    if (!mini) {
      if (k === '?') { setHelpOpen(true); return }
      if (k === '/') { e.preventDefault(); setDrawer(pinned.includes('rescue') ? null : 'rescue'); window.requestAnimationFrame(() => rescueInput.current?.focus()); return }
      if (k === 'n') { e.preventDefault(); setNotesOpen(true); window.requestAnimationFrame(() => notesRef.current?.focus()); return }
    }
    if (paused) return
    if (k === 'ArrowRight' || k === 'j') goTo(index + 1)
    else if (k === 'ArrowLeft' || k === 'k') goTo(index - 1)
    else if (k === 's') goTo(index + 1, true)
  }, [drawer, goTo, helpOpen, hidden, index, paused, pinned, setHidden, togglePause])

  useEffect(() => {
    const onPage = (e: KeyboardEvent) => onKey(e, false)
    window.addEventListener('keydown', onPage)
    return () => window.removeEventListener('keydown', onPage)
  }, [onKey])

  const floatingWin = floating.win
  useEffect(() => {
    if (!floatingWin) return
    const onMini = (e: KeyboardEvent) => onKey(e, true)
    floatingWin.addEventListener('keydown', onMini)
    return () => floatingWin.removeEventListener('keydown', onMini)
  }, [floatingWin, onKey])

  // The floating window keeps the clock moving from its own timer: this page's timers slow down once it is hidden.
  useEffect(() => {
    if (!floatingWin) return
    const timer = floatingWin.setInterval(tick, 1000)
    return () => floatingWin.clearInterval(timer)
  }, [floatingWin, tick])

  const isLast = index === steps.length - 1
  const doneCount = steps.filter((s, i) => i < index && !skipped.includes(s.id) && clock.secondsOn(s.id) > 0).length
  const closing = isLast ? demo.closingQuestions : []
  const useCase = stepUseCase(step.useCaseId)
  const script = scripts.find((sc) => sc.useCaseId === step.useCaseId && scriptHasContent(sc)) ?? null
  // The step's Ask fold: the use case's questions, the library questions tied to this step, then the discovery questions tied here.
  const stepAsks = [
    ...(script ? scriptQuestionsAtStep(script, step.id).map((q) => ({ id: q.id, question: q.question, linked: q.stepOnly })) : []),
    ...demo.discovery.filter((q) => askedAtStep(q.askDuring, step)).map((q) => ({ id: `d:${q.id}`, question: q.question, linked: true })),
  ]
  const leftSeconds = targetMinutes * 60 - elapsed
  const note = (notes[step.id] ?? '').trim()
  // The time signals count down to when the demo should be over: the plan plus the pauses, or the meeting's end if sooner.
  const deadlineSeconds = runDeadlineSeconds({ startedAt: run.startedAt, plannedMinutes: targetMinutes, pausedSeconds: runPausedSeconds(run, nowDate), scheduledStart: demo.scheduledStart, meetingMinutes: demo.meetingMinutes })
  const wallSeconds = Math.max(0, (clock.now - Date.parse(run.startedAt)) / 1000)
  const signal = runSignal(deadlineSeconds - wallSeconds, deadlineSeconds)
  const stillToShow = steps.slice(index + 1).filter((s) => !skipped.includes(s.id))
  const hasPins = pinned.length > 0
  const panelBody = (panel: RunPanelKey) => (
    <RunPanelBody
      panel={panel} demo={demo} rescue={rescue} docs={docs} ask={ask} scripts={scripts} currentUseCaseId={step.useCaseId ?? null} currentStep={step}
      mentioned={mentioned} onToggleMentioned={toggleMentioned} rescueInput={rescueInput}
    />
  )

  return (
    <div className={cn('flex flex-col gap-3 rounded-xl p-3 sm:p-4', STAGE_BG, signal && SIGNAL_RING[signal])}>
      {/* The clock and End stay in reach while the step scrolls under them. The negative top is the page's own padding (pages/Demos.tsx), so no strip of the step shows above the bar. */}
      <div className={cn('sticky -top-4 z-10 md:-top-6 -mx-3 -mt-3 flex flex-col gap-2 rounded-t-xl px-3 pb-1 pt-3 sm:-mx-4 sm:-mt-4 sm:px-4 sm:pt-4', STAGE_BG)}>
      <div className="flex flex-wrap items-center justify-between gap-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg', THEME_FILL)}><Presentation className="h-5 w-5" /></span>
          <div className="min-w-0">
            <p className="truncate font-semibold">{demo.title}</p>
            <p className="truncate text-xs text-white/70">{[...demo.products.map((p) => p.name), t('demos.run.delivery_mode')].join(' · ')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SaveIndicator state={saveState} />
          <span className={cn('font-mono text-2xl font-semibold tabular-nums', paused ? STAGE_PACE.close : STAGE_PACE[runPace(elapsed, targetMinutes)])} title={t('demos.run.elapsed_hint')}>
            {formatRunClock(elapsed)}
            <span className="ml-1 font-sans text-xs font-normal text-white/60">
              / {t('demos.minutes', { count: targetMinutes })} · {leftSeconds >= 0 ? t('demos.run.time_left', { time: formatRunClock(leftSeconds) }) : t('demos.run.time_over', { time: formatRunClock(-leftSeconds) })}
            </span>
          </span>
          <Button size="sm" variant={paused ? 'default' : 'outline'} className={paused ? undefined : STAGE_OUTLINE} disabled={busy} onClick={() => void togglePause()} title={t(paused ? 'demos.run.resume_hint' : 'demos.run.pause_hint')}>
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}{t(paused ? 'demos.run.resume' : 'demos.run.pause')}
          </Button>
          {!ownWindow && <Button size="sm" variant="ghost" className={STAGE_GHOST} onClick={popOut} title={t('demos.run.own_window_hint')} aria-label={t('demos.run.own_window')}><AppWindow className="h-4 w-4" /></Button>}
          <Button
            size="sm" variant={floatingWin ? 'secondary' : 'ghost'} className={floatingWin ? undefined : STAGE_GHOST} disabled={!floating.supported} aria-pressed={!!floatingWin} onClick={() => void toggleFloating()}
            title={t(!floating.supported ? 'demos.run.floating_unsupported' : floatingWin ? 'demos.run.floating_close' : 'demos.run.floating_hint')} aria-label={t('demos.run.floating')}
          >
            <PictureInPicture2 className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" className={STAGE_GHOST} onClick={() => setHidden(true)} title={t('demos.run.hide_hint')} aria-label={t('demos.run.hide')}><EyeOff className="h-4 w-4" /></Button>
          <Button size="sm" variant="ghost" className={STAGE_GHOST} onClick={() => setHelpOpen(true)} title={t('demos.run.shortcuts')} aria-label={t('demos.run.shortcuts')}><Keyboard className="h-4 w-4" /></Button>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void endDemo()}><Flag className="h-3.5 w-3.5" />{t('demos.run.end')}</Button>
        </div>
      </div>

      <div className="h-1.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={index + 1} aria-label={t('demos.run.step_of', { n: index + 1, total: steps.length })}>
        <div className="h-full bg-[var(--color-primary-light,#2563eb)] transition-all dark:bg-[var(--color-primary-dark,#3b82f6)]" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
      </div>
      {actionError && <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(actionError, { defaultValue: actionError })}</span></div>}
      {paused && (
        <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950">
          <p className="flex items-center gap-2 text-sm text-amber-900 dark:text-amber-100"><Pause className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />{t('demos.run.paused_banner', { time: formatRunClock(thisPause) })}</p>
          <Button size="sm" disabled={busy} onClick={() => void togglePause()}><Play className="h-3.5 w-3.5" />{t('demos.run.resume')}</Button>
        </div>
      )}
      {signal && signalClosed !== signal && (
        <div role="status" aria-live="polite" className={cn('flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm', SIGNAL_BANNER[signal])}>
          <p className="flex min-w-0 items-start gap-2">
            <AlarmClock className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">
              <span className="font-semibold">{t(`demos.run.signal_${signal}`)}</span>
              {' · '}{stillToShow.length > 0 ? t('demos.run.signal_still', { steps: stillToShow.map((s) => s.title).join(', ') }) : t('demos.run.signal_last')}
            </span>
          </p>
          <button type="button" onClick={() => setSignalClosed(signal)} title={t('demos.run.signal_dismiss')} aria-label={t('demos.run.signal_dismiss')} className="shrink-0 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
      )}
      </div>

      <DemoRunTimeline startedAt={run.startedAt} events={events} now={clock.now} deadlineSeconds={deadlineSeconds} signal={signal} steps={steps} useCases={demo.useCases} skipped={skipped} index={index} />
      <DemoRunAttendees demo={demo} absent={absent} onToggle={toggleAbsent} />

      <div className={cn('grid grid-cols-1 gap-3 lg:grid-cols-[230px_minmax(0,1fr)_52px]', hasPins && 'xl:grid-cols-[230px_minmax(0,1fr)_320px_52px]')}>
        <nav aria-label={t('demos.run.steps_label')} className={cn('lg:sticky lg:top-24 lg:col-start-1 lg:row-start-1 lg:self-start', paused && 'opacity-60')}>
          <div className="lg:hidden">
            <Select value={index} disabled={paused} aria-label={t('demos.run.jump')} onChange={(e) => goTo(Number(e.target.value))}>
              {steps.map((s, i) => <option key={s.id} value={i}>{i + 1}. {s.title}{skipped.includes(s.id) ? ` (${t('demos.run.skipped')})` : ''}</option>)}
            </Select>
          </div>
          <div className={cn(CARD, 'hidden p-1.5 lg:block')}>
            <div className="flex flex-col gap-2">
              {stepGroups.map((g) => (
                <div key={g.steps[0]!.id}>
                  {groupedSteps && <UseCaseGroupHead useCase={g.useCase} className="px-2 pb-1 pt-1.5" clamp />}
                  <ol className="flex flex-col gap-0.5">
                    {g.steps.map((s, j) => {
                const i = g.start + j
                const isSkipped = skipped.includes(s.id)
                const seconds = clock.secondsOn(s.id)
                const isDone = i < index && !isSkipped && seconds > 0
                return (
                  <li key={s.id}>
                    <button
                      type="button" onClick={() => goTo(i)} disabled={paused} aria-current={i === index ? 'step' : undefined}
                      className={cn(
                        'flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm',
                        i === index ? cn(THEME_SOFT, 'font-medium text-gray-900 dark:text-gray-100') : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-gray-100',
                      )}
                    >
                      <span className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                        i === index ? THEME_FILL : isDone ? 'bg-emerald-600 text-white dark:bg-emerald-500' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
                      )}>
                        {isDone ? <Check className="h-3 w-3" aria-label={t('demos.run.done')} /> : i + 1}
                      </span>
                      <span className={cn('min-w-0 flex-1 break-words', isSkipped && 'line-through opacity-70')}>
                        {s.title}
                        <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">
                          {t('demos.minutes', { count: s.durationMinutes })}
                          {seconds > 0 && i !== index ? ` · ${formatRunClock(seconds)}` : ''}
                          {isSkipped ? ` · ${t('demos.run.skipped')}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
                  </ol>
                </div>
              ))}
            </div>
            <p className="px-2 pb-1 pt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.run.done_count', { count: doneCount })}{skipped.length > 0 ? ` · ${t('demos.run.skipped_count', { count: skipped.length })}` : ''}</p>
          </div>
        </nav>

        <section id="demo-run-step" className={cn(CARD, 'scroll-mt-24 sm:p-6 lg:col-start-2 lg:row-start-1')}>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <DynamicIcon name={step.icon} className="mt-1 h-6 w-6 shrink-0" style={step.iconColor ? { color: step.iconColor } : undefined} />
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
                  <span>{t('demos.run.step_of', { n: index + 1, total: steps.length })}{useCase ? <span title={useCase.goal.trim() || undefined}> · {useCase.title}</span> : null}</span>
                  {step.optional && <span className={MUTED_PILL}><HelpCircle className="h-3 w-3" />{t('admin.demo_steps.optional')}</span>}
                  {several && <span className={MUTED_PILL}>{step.productId === null ? t('demos.all_products') : productName.get(step.productId)}</span>}
                  {skipped.includes(step.id) && <span className={WARN_PILL}><SkipForward className="h-3 w-3" />{t('demos.run.skipped')}</span>}
                </p>
                <h2 className="break-words text-xl font-semibold text-gray-900 dark:text-gray-100 sm:text-2xl">{step.title}</h2>
              </div>
            </div>
            <span className={cn('inline-flex items-center gap-1 text-sm tabular-nums', STEP_PACE[runPace(clock.secondsOn(step.id), step.durationMinutes)])} title={t('demos.run.step_pace_hint')}>
              <Clock className="h-3.5 w-3.5" />{formatRunClock(clock.secondsOn(step.id))} / {formatRunClock(step.durationMinutes * 60)}
            </span>
          </div>

          <StepBody step={step} />

          <StepScript script={script} questions={stepAsks} open={scriptOpen} onToggle={(part) => setScriptOpen((o) => ({ ...o, [part]: !o[part] }))} />

          {closing.length > 0 && (
            <div className="mt-4 rounded-lg border-2 border-indigo-300 bg-indigo-50 p-4 dark:border-indigo-700 dark:bg-indigo-950/40">
              <p className={cn(LABEL, 'text-indigo-700 dark:text-indigo-300')}>{t('demos.sheet.closing_title')}</p>
              {closing.map((c) => (
                <p key={c.productId} className="mt-1 text-lg italic text-gray-900 dark:text-gray-100">{c.question}{several && <span className="ml-2 text-xs not-italic text-gray-500 dark:text-gray-400">{c.productName}</span>}</p>
              ))}
            </div>
          )}

          <div className="mt-5">
            <button type="button" aria-expanded={notesOpen} aria-controls="demo-run-notes-body" onClick={() => setNotesOpen((o) => !o)} className={cn(LABEL, 'flex w-full min-w-0 items-center gap-1 text-left')}>
              <StickyNote className="h-3.5 w-3.5 shrink-0" /><span id="demo-run-notes-label" className="shrink-0">{t('demos.run.notes_label')}</span>
              {!notesOpen && note && <span className="min-w-0 truncate font-normal normal-case tracking-normal">· {note.split('\n')[0]}</span>}
              <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', notesOpen && 'rotate-180')} />
            </button>
            <div id="demo-run-notes-body" className={cn(!notesOpen && 'hidden')}>
            <Textarea
              id="demo-run-notes" aria-labelledby="demo-run-notes-label" ref={notesRef} rows={2} className="mt-1" maxLength={DEMO_RUN_STEP_NOTE_MAX} value={notes[step.id] ?? ''} placeholder={t('demos.run.notes_placeholder')}
              onChange={(e) => { const next = { ...notes, [step.id]: e.target.value }; setNotes(next); save({ stepNotes: next }) }}
            />
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.run.notes_hint')}</p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
            <Button size="sm" variant="outline" disabled={paused || index === 0} onClick={() => goTo(index - 1)}><ArrowLeft className="h-3.5 w-3.5" />{t('demos.run.back')}</Button>
            <div className="flex flex-wrap gap-2">
              {!isLast && <Button size="sm" variant="ghost" disabled={paused} onClick={() => goTo(index + 1, true)}><SkipForward className="h-3.5 w-3.5" />{t('demos.run.skip')}</Button>}
              {isLast
                ? <Button size="sm" disabled={busy} onClick={() => void endDemo()}><Flag className="h-3.5 w-3.5" />{t('demos.run.wrap_up')}</Button>
                : <Button size="sm" disabled={paused} onClick={() => goTo(index + 1)} className="max-w-full"><ArrowRight className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{t('demos.run.next', { title: steps[index + 1]!.title })}</span></Button>}
            </div>
          </div>
        </section>

        {/* The dock, with the drawer hanging off it so both stay in view while the step scrolls. */}
        <div className={cn('relative lg:sticky lg:top-24 lg:col-start-3 lg:row-start-1 lg:self-start', hasPins && 'xl:col-start-4')}>
          <RunDock pinned={pinned} open={drawer} onPick={pickPanel} />
          {drawer && !pinned.includes(drawer) && (
            <RunPanelCard
              panel={drawer} mode="drawer" onPin={() => pinPanel(drawer)} onClose={() => setDrawer(null)}
              className={cn(
                'absolute inset-x-0 top-full z-20 mt-2 max-h-[calc(100vh-12rem)] overflow-y-auto shadow-2xl lg:inset-x-auto lg:right-full lg:top-0 lg:mr-3 lg:mt-0 lg:w-[340px]',
                hasPins && 'xl:mr-[calc(320px+1.5rem)]',
              )}
            >
              {panelBody(drawer)}
            </RunPanelCard>
          )}
        </div>

        {/* The pinned column: only there while a panel is pinned. Under the step on a narrower screen. */}
        {hasPins && (
          <aside aria-label={t('demos.run.pinned_label')} className="flex flex-col gap-3 lg:col-span-3 lg:row-start-2 xl:sticky xl:top-24 xl:col-span-1 xl:col-start-3 xl:row-start-1 xl:max-h-[calc(100vh-8rem)] xl:self-start xl:overflow-y-auto">
            {pinned.map((panel) => <RunPanelCard key={panel} panel={panel} mode="pinned" onPin={() => togglePin(panel)}>{panelBody(panel)}</RunPanelCard>)}
          </aside>
        )}
      </div>

      {hidden && <PrivacyScreen onShow={() => setHidden(false)} />}

      {floatingWin && createPortal(
        hidden ? <PrivacyScreen mini onShow={() => setHidden(false)} /> : <MiniRunner
          title={demo.title} step={step} index={index} total={steps.length} nextTitle={isLast ? null : steps[index + 1]!.title}
          elapsed={elapsed} targetMinutes={targetMinutes} stepSeconds={clock.secondsOn(step.id)} paused={paused} busy={busy} signal={signal}
          onPrev={() => goTo(index - 1)} onNext={() => goTo(index + 1)} onSkip={() => goTo(index + 1, true)} onPause={() => void togglePause()}
          onFull={() => { floating.close(); window.focus() }}
        />,
        floatingWin.document.body,
      )}

      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title={t('demos.run.shortcuts')} titleIcon={Keyboard}>
        <ul className="divide-y divide-gray-200 dark:divide-gray-700">
          {SHORTCUTS.map((s) => (
            <li key={s.label} className="flex items-center justify-between gap-3 py-2 text-sm text-gray-800 dark:text-gray-200">
              {t(`demos.run.shortcut.${s.label}`)}
              <span className="flex gap-1">{s.keys.map((k) => <kbd key={k} className={KBD}>{k}</kbd>)}</span>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  )
}
