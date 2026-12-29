import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlarmClock, AlertCircle, AppWindow, ArrowLeft, ArrowRight, ChevronDown, Clock, Drama, Ellipsis, Eye, EyeOff, Flag, HelpCircle, Keyboard, Maximize2, MessageCircleQuestion,
  Package, Pause, PictureInPicture2, Play, Presentation, SkipForward, StickyNote, Target, Users, X,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { isRunPopOut, isRunRehearsal, runPopOutUrl, runWindowAlive, runWindowName, RUN_WINDOW_BEAT_MS } from '../../lib/demoRunWindow.js'
import { cn } from '../../lib/utils.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { useCardBarLook } from '../../store/branding.js'
import { CARD_BAR_LOOKS } from '../../../shared/cardBar.js'
import { Button } from '../ui/button.js'
import { cardBarClass } from '../ui/card-bar.js'
import { Dialog } from '../ui/dialog.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import { groupStepsByUseCase, scriptHasContent, scriptQuestionsAtStep, type DemoUseCaseScript } from '../../../shared/demoUseCases.js'
import { askedAtStep } from '../../../shared/demoQuestionLinks.js'
import { runTones, type NotesPlace, type RunTone } from '../../../shared/demoRunView.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import type { DemoStep } from '../../../shared/demoSteps.js'
import {
  cleanRunState, DEMO_RUN_EVENTS_MAX, DEMO_RUN_STEP_NOTE_MAX, formatRunClock, runDeadlineSeconds, runElapsedSeconds, runPace, runPausedSeconds, runSignal,
  type DemoRun, type DemoRunEvent, type DemoRunRescue, type DemoRunState, type DemoRunView, type RunPace, type RunSignal,
} from '../../../shared/demoRun.js'
import { RUN_TICKS_STORAGE_PREFIX } from '../../../shared/demoRunFolds.js'
import { canRehearse, meetingIsNear, newRehearsal, toggleRehearsalPause } from '../../../shared/demoRehearsal.js'
import type { RunPanelKey } from '../../../shared/demoRunPanels.js'
import { CARD, ERROR_BOX, MUTED_PILL, WARN_PILL } from './demoUi.js'
import { DemoGreenRoom } from './DemoGreenRoom.js'
import { DemoRunStage, StageMenuButton } from './DemoRunStage.js'
import { StepBody, StepScript, type ScriptPart } from './DemoRunStep.js'
import { DemoWalkthrough } from './DemoWalkthrough.js'
import { SIGNAL_RING, STAGE_BG, STAGE_ON, STAGE_OUTLINE, STAGE_PACE, toneClass } from './demoRunUi.js'
import { attendeesOf, DemoRunAttendees } from './DemoRunAttendees.js'
import { DemoRunTimeline } from './DemoRunTimeline.js'
import { RunDock, RunEdgeButton, RunPanelBody, RunPanelCard, runPanelId, usePinnedPanels } from './DemoRunTools.js'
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
// v1.569.0, the presenter's tools: the answers to reach for are panels
// (DemoRunTools.tsx), pinned beside the step or opened over it; and with 10 and
// 5 minutes left the stage's frame turns amber, then red, with a line saying
// what is still to show.
//
// v1.636.0: Start Demo lands on the Green room (DemoGreenRoom.tsx). Both screens
// fill the page beside a folded sidebar, with no page header. On a wide screen
// the presenter view never scrolls as a whole: the walkthrough, the step and
// the pinned panels scroll by themselves, so the clock and Next stay put. The
// tools, the run's timeline and who is on the call show only when asked for.
//
// v1.637.0: Start Rehearsing (src/shared/demoRehearsal.ts) opens the same view
// on a run that only this page knows. Nothing is saved or sent, and ending it
// or leaving the page clears it. Any new write here must stay behind `rehearsal`.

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
const KBD = 'inline-flex min-w-6 items-center justify-center rounded border border-gray-300 bg-gray-50 px-1.5 py-0.5 font-mono text-[11px] text-gray-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200'

// The frame around the floating window once a time signal shows; the stage's is SIGNAL_RING.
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
  { keys: ['T'], label: 'tools' },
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
  const [startError, setStartError] = useState<string | null>(null)
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const ownWindow = isRunPopOut(search)
  // Whether the demo is being presented in its own window, opened from this page or found already open.
  const [elsewhere, setElsewhere] = useState<false | 'demo' | 'rehearsal'>(false)
  // A rehearsal in progress on this page. It is never on the server.
  const [rehearsal, setRehearsal] = useState<DemoRun | null>(null)
  const rehearsing = rehearsal !== null
  const openRehearsing = ownWindow && isRunRehearsal(search)
  const [reload, setReload] = useState(0)
  const lastHeard = useRef<number | null>(null)
  const opened = useRef<Window | null>(null)
  // Held here, not in the presenter view, so the Green room can open it inside the click that starts the demo.
  const floating = useFloatingWindow(demo?.title ?? '')

  const comeBack = useCallback(() => {
    lastHeard.current = null
    opened.current = null
    setElsewhere(false)
    // What the other window saved is read again before presenting here.
    setReload((n) => n + 1)
  }, [])

  const post = useRunChannel(demoId, (message) => {
    if (ownWindow) { if (message === 'who') post(rehearsing ? 'rehearsing' : 'here'); return }
    if (message === 'here' || message === 'rehearsing') { lastHeard.current = Date.now(); setElsewhere(message === 'here' ? 'demo' : 'rehearsal') }
    else if (message === 'closed') comeBack()
    else if (message === 'ended') { post('ack'); setElsewhere(false); navigate(`/demos/${demoId}?tab=review`) }
  })

  useEffect(() => {
    if (!ownWindow) { post('who'); return }
    const beatMessage = rehearsing ? 'rehearsing' : 'here'
    post(beatMessage)
    const beat = window.setInterval(() => post(beatMessage), RUN_WINDOW_BEAT_MS)
    const leaving = () => post('closed')
    window.addEventListener('pagehide', leaving)
    return () => { window.clearInterval(beat); window.removeEventListener('pagehide', leaving) }
  }, [ownWindow, post, rehearsing])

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
   * sent to the demo once `first` is done (starting it, or saving what this page holds); it closes again when that
   * fails. False when the browser blocked it.
   */
  const openOwnWindow = useCallback((first: () => Promise<boolean>, rehearse = false): boolean => {
    const win = window.open('about:blank', runWindowName(demoId), 'popup,width=1280,height=860')
    if (!win) return false
    opened.current = win
    void first().then((ok) => {
      if (!ok) { opened.current = null; win.close(); return }
      win.location.href = runPopOutUrl(demoId, rehearse)
      // Leave the new window time to load before its silence counts.
      lastHeard.current = Date.now() + 10_000
      setElsewhere(rehearse ? 'rehearsal' : 'demo')
    })
    return true
  }, [demoId])

  const presentHere = () => {
    post('takeover')
    // A window that does not answer is closed from here, where this page opened it.
    window.setTimeout(() => { if (opened.current && !opened.current.closed) { opened.current.close(); comeBack() } }, 1500)
  }

  // The ticks and the panels follow the run's start time, so the demo on the page carries it from the first second.
  const beginRehearsal = useCallback((d: DemoDetail) => {
    const run = newRehearsal(d.meetingMinutes)
    setDemo({ ...d, runStartedAt: run.startedAt })
    setRehearsal(run)
  }, [])

  const endRehearsal = () => {
    floating.close()
    setRehearsal(null)
    setDemo((d) => (d ? { ...d, runStartedAt: null } : d))
    if (!ownWindow) return
    // Back to the page that opened this window; where the browser won't close it, it shows the Green room.
    post('closed')
    window.close()
    navigate(runPopOutUrl(demoId), { replace: true })
  }

  useEffect(() => {
    let cancelled = false
    setRehearsal(null)
    setDemo(null)
    setView(null)
    setError(null)
    const base = `/api/demos/${encodeURIComponent(demoId)}`
    void Promise.all([api.get<DemoDetail>(base), api.get<DemoRunView>(`${base}/run`)]).then(([d, r]) => {
      if (cancelled) return
      if (d.data && r.data) {
        setView(r.data)
        if (openRehearsing && !r.data.run && d.data.status === 'planned' && canRehearse(d.data.scheduledStart, Date.now())) beginRehearsal(d.data)
        else setDemo(d.data)
      }
      else setError(d.error ?? r.error ?? 'errors.network')
    })
    return () => { cancelled = true }
    // `openRehearsing` is read when the window opens; ending the rehearsal changes the address and must not load again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoId, reload, beginRehearsal])

  const start = async (): Promise<DemoRun | null> => {
    setStarting(true)
    setStartError(null)
    const res = await api.post<DemoRun>(`/api/demos/${encodeURIComponent(demoId)}/run/start`, {})
    setStarting(false)
    if (!res.data) setStartError(res.error ?? 'errors.network')
    return res.data ?? null
  }

  // The extra window opens inside the click, before the clock starts, so a blocked window never leaves a demo running.
  const startAt = async (place: NotesPlace, rehearse: boolean) => {
    setStartError(null)
    if (place === 'window') {
      if (!openOwnWindow(async () => rehearse || !!(await start()), rehearse)) setStartError('demos.run.popup_blocked')
      return
    }
    if (place === 'floating' && !(await floating.open())) { setStartError('demos.run.floating_failed'); return }
    if (rehearse) { if (demo) beginRehearsal(demo); return }
    const run = await start()
    if (run) { setDemo((d) => (d ? { ...d, runStartedAt: run.startedAt } : d)); setView((v) => (v ? { ...v, run } : v)) }
    else floating.close()
  }

  const card = (children: React.ReactNode) => (
    <DemoRunStage>
      {!ownWindow && <div className="md:hidden"><StageMenuButton /></div>}
      <div className="flex flex-1 items-center justify-center">{children}</div>
    </DemoRunStage>
  )
  if (error) return card(<div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error === 'errors.not_found' ? 'demos.not_found' : error, { defaultValue: error })}</span></div>)
  if (!demo || !view) return card(<Spinner className="h-6 w-6 border-white/30 border-t-white dark:border-white/30 dark:border-t-white" />)
  // Only its presenter runs a demo; everyone else reads it.
  if (!demo.isOwner) return <Navigate to={`/demos/${demo.id}`} replace />
  if (view.run?.endedAt || demo.status === 'completed' || demo.status === 'abandoned') return <Navigate to={`/demos/${demo.id}?tab=review`} replace />

  if (elsewhere && !ownWindow) {
    return card(
      <div className={cn(CARD, 'flex max-w-xl flex-col items-center gap-3 px-6 py-8 text-center')}>
        <AppWindow className="h-8 w-8 text-indigo-600 dark:text-indigo-400" />
        <p className={LABEL}>{t(elsewhere === 'rehearsal' ? 'demos.rehearsal.name' : 'demos.run.kicker')}</p>
        <h2 className="break-words text-lg font-semibold text-gray-900 dark:text-gray-100">{t(elsewhere === 'rehearsal' ? 'demos.rehearsal.elsewhere_title' : 'demos.run.elsewhere_title')}</h2>
        <p className="text-sm text-gray-600 dark:text-gray-300">{t(elsewhere === 'rehearsal' ? 'demos.rehearsal.elsewhere_body' : 'demos.run.elsewhere_body')}</p>
        <div className="flex flex-wrap justify-center gap-2">
          {opened.current && <Button size="sm" variant="outline" onClick={() => opened.current?.focus()}><AppWindow className="h-3.5 w-3.5" />{t('demos.run.show_window')}</Button>}
          {elsewhere === 'rehearsal'
            ? <Button size="sm" onClick={presentHere}><Flag className="h-3.5 w-3.5" />{t('demos.rehearsal.end')}</Button>
            : <Button size="sm" onClick={presentHere}><Presentation className="h-3.5 w-3.5" />{t('demos.run.present_here')}</Button>}
        </div>
      </div>,
    )
  }

  const run = view.run ?? rehearsal
  if (!run) return <DemoGreenRoom demo={demo} checks={view.checks} record={view.record} ownWindow={ownWindow} starting={starting} error={startError} floatingSupported={floating.supported} onStart={(place, rehearse) => void startAt(place, rehearse)} />
  if (demo.plan.steps.length === 0) return card(<div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.run.no_steps')}</span></div>)
  return <Running key={`${demo.id}:${reload}`} demo={demo} initial={run} onEndRehearsal={view.run ? null : endRehearsal} rescue={view.rescue} docs={view.docs} ask={view.ask} scripts={view.scripts ?? []} ownWindow={ownWindow} openOwnWindow={openOwnWindow} floating={floating} />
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

/** What the presenter reaches for least, behind one button in the header. */
function MoreMenu({ items }: { items: { key: string; icon: ComponentType<{ className?: string }>; label: string; hint?: string; disabled?: boolean; onClick: () => void }[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    // Before the presenter view's own keys, where Esc hides the screen.
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) } }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', esc, true) }
  }, [open])
  return (
    <div ref={box} className="relative">
      <Button size="lg" variant="outline" className={cn('w-10 px-0', STAGE_OUTLINE, open && STAGE_ON)} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={t('demos.run.more')} aria-label={t('demos.run.more')}><Ellipsis className="h-4 w-4" /></Button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-1.5 w-72 rounded-lg border border-gray-200 bg-white p-1 shadow-xl dark:border-gray-700 dark:bg-gray-800">
          {items.map((i) => (
            <button
              key={i.key} type="button" role="menuitem" disabled={i.disabled} onClick={() => { setOpen(false); i.onClick() }}
              className="flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 disabled:opacity-60 disabled:hover:bg-transparent dark:text-gray-100 dark:hover:bg-gray-700"
            >
              <i.icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
              <span className="min-w-0"><span className="block font-medium">{i.label}</span>{i.hint && <span className="block text-xs text-gray-500 dark:text-gray-400">{i.hint}</span>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Running({ demo, initial, onEndRehearsal, rescue, docs, ask, scripts, ownWindow, openOwnWindow, floating }: {
  demo: DemoDetail
  initial: DemoRun
  /** Set while rehearsing: the run is on this page only, and this throws it away. */
  onEndRehearsal: (() => void) | null
  rescue: DemoRunRescue[]
  /** Copied documentation covers the demo's products. */
  docs: boolean
  /** The presenter can ask the AI Assistant in Rescue Me. */
  ask: boolean
  /** What each use case picked to say, shown on the step card. */
  scripts: DemoUseCaseScript[]
  /** This is the presenter view's own window (no sidebar or header around it). */
  ownWindow: boolean
  /** Opens that window once `first` has finished; false when the browser blocked it. */
  openOwnWindow: (first: () => Promise<boolean>) => boolean
  floating: ReturnType<typeof useFloatingWindow>
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const steps = demo.plan.steps
  // The steps under their use cases (v1.567.0); the order and the numbering are the plan's own.
  const stepGroups = useMemo(() => groupStepsByUseCase(steps, demo.useCases), [steps, demo.useCases])
  const tones = useMemo(() => runTones(stepGroups), [stepGroups])
  const toneOf = (s: DemoStep): RunTone => (s.useCaseId ? tones.get(s.useCaseId) ?? 0 : 0)
  const base = `/api/demos/${encodeURIComponent(demo.id)}/run`
  const rehearsal = onEndRehearsal !== null
  const { save, flush, state: saveState } = useRunAutosave(demo.id, rehearsal)
  const [run, setRun] = useState<DemoRun>(initial)
  const start = useMemo<DemoRunState>(() => cleanRunState(initial.state), [initial])
  // The step the run was left on, when the plan still has it; else the first.
  const [index, setIndex] = useState(() => Math.max(0, steps.findIndex((s) => s.id === start.currentStepId)))
  const [skipped, setSkipped] = useState<string[]>(start.skippedStepIds)
  const [notes, setNotes] = useState<Record<string, string>>(start.stepNotes)
  const [mentioned, setMentioned] = useState<string[]>(start.competitorIds)
  // The tools: the pinned panels are the presenter's own (kept in the browser); one other panel can be open over the step.
  const { pinned, toggle: togglePin } = usePinnedPanels()
  const [drawer, setDrawer] = useState<RunPanelKey | null>(null)
  // Whether the icons are out on the right edge of a wide screen; on a narrow one they are a row under the step.
  const [toolsOpen, setToolsOpen] = useState(false)
  const isWide = useMediaQuery('(min-width: 1024px)')
  // Room for a pinned column of its own; under this it goes below the walkthrough.
  const isWidest = useMediaQuery('(min-width: 1280px)')
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [peopleOpen, setPeopleOpen] = useState(false)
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
  const stepBody = useRef<HTMLDivElement | null>(null)

  const step = steps[index] ?? steps[0]!
  const paused = !!run.pausedAt
  const clock = useStepClock(start.stepSeconds, step.id, paused)
  const { commit, switchTo, tick } = clock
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

  // What a rehearsal left in the browser goes with it, however the presenter leaves.
  useEffect(() => {
    if (!rehearsal) return
    return () => {
      writeHidden(demo.id, false)
      try { window.localStorage.removeItem(RUN_TICKS_STORAGE_PREFIX + demo.id) } catch { /* storage is off: nothing was kept */ }
    }
  }, [demo.id, rehearsal])

  // Bank the running step time every 30 seconds, so a closed tab loses at most that.
  useEffect(() => {
    const timer = window.setInterval(() => { if (!paused) save({ stepSeconds: commit() }) }, 30_000)
    return () => window.clearInterval(timer)
  }, [commit, paused, save])

  const act = useCallback(async (action: 'pause' | 'resume' | 'end'): Promise<DemoRun | null> => {
    if (rehearsal) {
      if (action !== 'end') { setRun((r) => toggleRehearsalPause(r)); addEvent(action) }
      return null
    }
    setBusy(true)
    setActionError(null)
    const res = await api.post<DemoRun>(`${base}/${action}`, {})
    setBusy(false)
    if (!res.data) { setActionError(res.error ?? 'errors.network'); return null }
    setRun(res.data)
    if (action !== 'end') addEvent(action)
    return res.data
  }, [addEvent, base, rehearsal])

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
    stepBody.current?.scrollTo({ top: 0 })
    if (!window.matchMedia('(min-width: 1024px)').matches) document.getElementById('demo-run-step')?.scrollIntoView({ block: 'start' })
  }, [addEvent, index, paused, save, skipped, step.id, steps, switchTo])

  const saveAll = useCallback(async (): Promise<boolean> => {
    save({ stepSeconds: commit(), currentStepId: step.id }, true)
    await flush()
    return true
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
    if (onEndRehearsal) { onEndRehearsal(); return }
    if (busy || !window.confirm(t('demos.run.end_confirm'))) return
    await saveAll()
    if (!(await act('end'))) return
    floating.close()
    const review = `/demos/${demo.id}?tab=review`
    if (!ownWindow) { navigate(review); return }
    // The page that opened this window shows the review and this window closes; with nobody listening, it shows it here.
    post('ended')
    closeTimer.current = window.setTimeout(() => { closeTimer.current = null; navigate(review) }, 800)
  }, [act, busy, demo.id, floating, navigate, onEndRehearsal, ownWindow, post, saveAll, t])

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

  // A pinned panel's icon brings its card into view; any other icon opens or closes that panel over the step.
  const pickPanel = useCallback((panel: RunPanelKey) => {
    if (pinned.includes(panel)) { setDrawer(null); document.getElementById(runPanelId(panel))?.scrollIntoView({ block: 'nearest' }); return }
    setDrawer((d) => (d === panel ? null : panel))
  }, [pinned])
  const foldTools = useCallback(() => { setToolsOpen(false); setDrawer(null) }, [])
  // Pinning puts the card beside the step and folds the icons back into the small button.
  const pinPanel = (panel: RunPanelKey) => { togglePin(panel); foldTools() }
  const openNotes = useCallback(() => {
    setNotesOpen(true)
    window.requestAnimationFrame(() => { notesRef.current?.focus(); notesRef.current?.scrollIntoView({ block: 'nearest' }) })
  }, [])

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
      if (k === '/') {
        e.preventDefault()
        if (pinned.includes('rescue')) setDrawer(null)
        else { setToolsOpen(true); setDrawer('rescue') }
        window.requestAnimationFrame(() => rescueInput.current?.focus())
        return
      }
      if (k === 't') { if (toolsOpen) foldTools(); else setToolsOpen(true); return }
      if (k === 'n') { e.preventDefault(); openNotes(); return }
    }
    if (paused) return
    if (k === 'ArrowRight' || k === 'j') goTo(index + 1)
    else if (k === 'ArrowLeft' || k === 'k') goTo(index - 1)
    else if (k === 's') goTo(index + 1, true)
  }, [drawer, foldTools, goTo, helpOpen, hidden, index, openNotes, paused, pinned, setHidden, togglePause, toolsOpen])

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
  const closing = isLast ? demo.closingQuestions : []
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

  const people = attendeesOf(demo)
  // The meeting came close during a rehearsal: say so, or the real demo is presented without being recorded.
  const nearMeeting = rehearsal && meetingIsNear(demo.scheduledStart, clock.now)
  const barLook = useCardBarLook()
  const pills = step.optional || several || skipped.includes(step.id)
  const pinnedCards = hasPins && (
    <aside aria-label={t('demos.run.pinned_label')} className={cn('flex flex-col gap-3.5', isWidest ? 'max-h-full w-[330px] shrink-0 self-start overflow-y-auto' : 'shrink-0')}>
      {pinned.map((panel) => <RunPanelCard key={panel} panel={panel} mode="pinned" onPin={() => togglePin(panel)}>{panelBody(panel)}</RunPanelCard>)}
    </aside>
  )

  return (
    <DemoRunStage className="gap-3.5" overlay={signal && <div aria-hidden="true" className={cn('pointer-events-none absolute inset-0 z-30', SIGNAL_RING[signal])} />}>
      {/* On a narrow screen the page scrolls and the clock and End stay in reach. The negative top is the stage's own padding, so no strip of the step shows above the bar. */}
      <div className={cn('flex shrink-0 flex-col gap-3.5 max-lg:sticky max-lg:-top-3 max-lg:z-20 max-lg:-mx-3 max-lg:-mt-3 max-lg:px-3 max-lg:pb-2 max-lg:pt-3 sm:max-lg:-top-5 sm:max-lg:-mx-5 sm:max-lg:-mt-5 sm:max-lg:px-5 sm:max-lg:pt-5', STAGE_BG)}>
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 text-white">
          {!ownWindow && <StageMenuButton />}
          <div className="min-w-0 flex-1 basis-52">
            <h1 className="truncate text-lg font-semibold leading-6" title={demo.title}>{demo.title}</h1>
            <p className="truncate text-sm text-[#c5d1ee]">{demo.products.map((p) => p.name).join(', ')}</p>
          </div>
          <SaveIndicator state={saveState} />
          <Button size="lg" variant="outline" className={cn('px-3.5', STAGE_OUTLINE, peopleOpen && STAGE_ON)} aria-expanded={peopleOpen} onClick={() => setPeopleOpen((o) => !o)} title={t('demos.run.attendees_hint')} aria-label={people.length > 0 ? t('demos.run.attendees_button', { on: people.filter((p) => !absent.includes(p.key)).length, total: people.length }) : t('demos.run.attendees_title')}>
            <Users className="h-4 w-4" /><span className="max-sm:hidden">{people.length > 0 ? t('demos.run.attendees_button', { on: people.filter((p) => !absent.includes(p.key)).length, total: people.length }) : t('demos.run.attendees_title')}</span>
          </Button>
          <span className="whitespace-nowrap" title={t('demos.run.elapsed_hint')}>
            <span className={cn('text-3xl font-bold tabular-nums', paused ? STAGE_PACE.close : STAGE_PACE[runPace(elapsed, targetMinutes)])}>{formatRunClock(elapsed)}</span>
            <span className="ml-2 text-sm tabular-nums text-[#c5d1ee]">{leftSeconds >= 0 ? t('demos.run.time_left', { time: formatRunClock(leftSeconds) }) : t('demos.run.time_over', { time: formatRunClock(-leftSeconds) })}</span>
          </span>
          <Button size="lg" variant={paused ? 'default' : 'outline'} className={cn('px-3.5', !paused && STAGE_OUTLINE)} disabled={busy} onClick={() => void togglePause()} title={t(paused ? 'demos.run.resume_hint' : 'demos.run.pause_hint')}>
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}{t(paused ? 'demos.run.resume' : 'demos.run.pause')}
          </Button>
          <span className="flex gap-2">
            <Button size="lg" variant="outline" className={cn('w-10 px-0', STAGE_OUTLINE)} onClick={openNotes} title={t('demos.run.note_button_hint')} aria-label={t('demos.run.notes_label')}><StickyNote className="h-4 w-4" /></Button>
            <Button size="lg" variant="outline" className={cn('w-10 px-0', STAGE_OUTLINE)} onClick={() => setHidden(true)} title={t('demos.run.hide_hint')} aria-label={t('demos.run.hide')}><EyeOff className="h-4 w-4" /></Button>
            <MoreMenu
              items={[
                ...(ownWindow || rehearsal ? [] : [{ key: 'window', icon: AppWindow, label: t('demos.run.own_window'), hint: t('demos.run.own_window_hint'), onClick: popOut }]),
                {
                  key: 'floating', icon: PictureInPicture2, label: t(floatingWin ? 'demos.run.floating_close' : 'demos.run.floating'), disabled: !floating.supported,
                  hint: t(floating.supported ? 'demos.run.floating_hint' : 'demos.run.floating_unsupported'), onClick: () => void toggleFloating(),
                },
                { key: 'shortcuts', icon: Keyboard, label: t('demos.run.shortcuts'), onClick: () => setHelpOpen(true) },
              ]}
            />
          </span>
          <Button size="lg" variant={rehearsal ? 'default' : 'destructive'} className="px-4" disabled={busy} onClick={() => void endDemo()}><Flag className="h-4 w-4" />{t(rehearsal ? 'demos.rehearsal.end' : 'demos.run.end')}</Button>
        </header>

        {rehearsal && (
          <p role="status" className={cn('flex items-center gap-2 rounded-lg border border-dashed px-4 py-2 text-sm', nearMeeting ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100' : 'border-white/50 bg-white/10 text-white')}>
            <Drama className="h-4 w-4 shrink-0" />
            <span className="min-w-0"><b className="font-semibold">{t('demos.rehearsal.name')}</b>{' · '}{t(nearMeeting ? 'demos.rehearsal.near' : 'demos.rehearsal.banner')}</span>
          </p>
        )}

        {/* The plan as one thin bar, a stretch per step as long as its minutes. It opens the timeline. */}
        <button
          type="button" aria-expanded={timelineOpen} onClick={() => setTimelineOpen((o) => !o)} title={t('demos.run.timeline_open')}
          aria-label={`${t('demos.run.timeline_open')}. ${t('demos.run.step_of', { n: index + 1, total: steps.length })}`} className="group -my-1.5 flex w-full gap-[3px] py-1.5"
        >
          {steps.map((s, i) => {
            const done = i < index && !skipped.includes(s.id)
            const share = i === index ? Math.min(100, Math.max(4, (clock.secondsOn(s.id) / Math.max(60, s.durationMinutes * 60)) * 100)) : done ? 100 : 0
            return (
              <span key={s.id} title={`${s.title} · ${t('demos.minutes', { count: s.durationMinutes })}`} style={{ flex: `${s.durationMinutes} 1 0` }} className={cn('h-[7px] min-w-1 overflow-hidden rounded-full bg-white/20 group-hover:bg-white/35', toneClass(toneOf(s)))}>
                <span className="block h-full rounded-full bg-[var(--run-mark)]" style={{ width: `${share}%` }} />
              </span>
            )
          })}
        </button>

        {actionError && <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(actionError, { defaultValue: actionError })}</span></div>}
        {paused && (
          <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 dark:border-amber-800 dark:bg-amber-950">
            <p className="flex items-center gap-2 text-sm text-amber-900 dark:text-amber-100"><Pause className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />{t('demos.run.paused_banner', { time: formatRunClock(thisPause) })}</p>
            <Button size="sm" disabled={busy} onClick={() => void togglePause()}><Play className="h-3.5 w-3.5" />{t('demos.run.resume')}</Button>
          </div>
        )}
        {signal && signalClosed !== signal && (
          <div role="status" aria-live="polite" className={cn('flex items-start justify-between gap-3 rounded-lg border px-4 py-2 text-sm', SIGNAL_BANNER[signal])}>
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

      {timelineOpen && <div className="shrink-0"><DemoRunTimeline startedAt={run.startedAt} events={events} now={clock.now} deadlineSeconds={deadlineSeconds} signal={signal} steps={steps} useCases={demo.useCases} skipped={skipped} index={index} onClose={() => setTimelineOpen(false)} /></div>}
      {peopleOpen && <div className="shrink-0"><DemoRunAttendees demo={demo} absent={absent} onToggle={toggleAbsent} /></div>}

      {/* Every gap here is 14px, and every column starts on the same line. With the icons out, the cards end 14px short of them. */}
      <div className={cn('relative flex flex-col gap-3.5 lg:min-h-80 lg:flex-1 lg:flex-row', isWide && (toolsOpen ? 'pr-12' : hasPins && '[@media(hover:none)]:pr-3.5'))}>
        {isWide
          ? (
            <div className={cn('flex max-h-full w-[286px] shrink-0 flex-col gap-3.5 self-start', hasPins && !isWidest && 'overflow-y-auto')}>
              <DemoWalkthrough groups={stepGroups} index={index} total={steps.length} skipped={skipped} paused={paused} secondsOn={clock.secondsOn} onGo={goTo} />
              {!isWidest && pinnedCards}
            </div>
          )
          : (
            <Select value={index} disabled={paused} aria-label={t('demos.run.jump')} onChange={(e) => goTo(Number(e.target.value))}>
              {steps.map((s, i) => <option key={s.id} value={i}>{i + 1}. {s.title}{skipped.includes(s.id) ? ` (${t('demos.run.skipped')})` : ''}</option>)}
            </Select>
          )}

        <section id="demo-run-step" aria-label={t('demos.run.step_of', { n: index + 1, total: steps.length })} className="flex min-w-0 scroll-mt-44 flex-col overflow-clip rounded-xl bg-white lg:min-h-0 lg:flex-1 dark:bg-gray-800">
          <div className={cn(cardBarClass(CARD_BAR_LOOKS[barLook].dark ? barLook : 'fading-grid'), 'run-step-bar flex min-h-[45px] shrink-0 items-center gap-x-3.5 px-4 py-2 sm:px-6', toneClass(toneOf(step)))}>
            <h2 className="flex min-w-0 items-center gap-2 text-lg font-semibold leading-6 max-lg:flex-1 lg:max-w-[60%] lg:shrink-0" title={step.title}>
              {step.icon && <DynamicIcon name={step.icon} className="h-5 w-5 shrink-0" />}
              <span className="min-w-0 max-lg:break-words lg:truncate">{step.title}</span>
            </h2>
            <span className={cn('inline-flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums', STAGE_PACE[runPace(clock.secondsOn(step.id), step.durationMinutes)])} title={t('demos.run.step_pace_hint')}>
              <Clock className="h-3.5 w-3.5" />{formatRunClock(clock.secondsOn(step.id))} / {formatRunClock(step.durationMinutes * 60)}
            </span>
            {step.why && <p className="min-w-0 flex-1 truncate text-sm text-[#e3e9f5] max-lg:hidden" title={`${t('demos.run.why')}: ${step.why}`}>{step.why}</p>}
          </div>

          <div ref={stepBody} className="px-4 py-4 sm:px-6 sm:py-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {pills && (
              <p className="mb-3 flex flex-wrap items-center gap-1.5">
                {step.optional && <span className={MUTED_PILL}><HelpCircle className="h-3 w-3" />{t('admin.demo_steps.optional')}</span>}
                {several && <span className={MUTED_PILL}><Package className="h-3 w-3" />{step.productId === null ? t('demos.all_products') : productName.get(step.productId)}</span>}
                {skipped.includes(step.id) && <span className={WARN_PILL}><SkipForward className="h-3 w-3" />{t('demos.run.skipped')}</span>}
              </p>
            )}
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
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t(rehearsal ? 'demos.rehearsal.notes_hint' : 'demos.run.notes_hint')}</p>
              </div>
            </div>
          </div>

          {/* Always in view: the step scrolls above it on a wide screen, the page under it on a narrow one. */}
          <div className="flex shrink-0 items-center gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-[7px] max-lg:sticky max-lg:-bottom-3 sm:px-6 sm:max-lg:-bottom-5 dark:border-gray-700 dark:bg-gray-800">
            <Button size="sm" variant="outline" disabled={paused || index === 0} onClick={() => goTo(index - 1)}><ArrowLeft className="h-3.5 w-3.5" />{t('demos.run.back')}</Button>
            <span className="flex-1" />
            {!isLast && <Button size="sm" variant="ghost" disabled={paused} onClick={() => goTo(index + 1, true)}><SkipForward className="h-3.5 w-3.5" />{t('demos.run.skip')}</Button>}
            {isLast
              ? <Button size="sm" disabled={busy} onClick={() => void endDemo()}><Flag className="h-3.5 w-3.5" />{t(rehearsal ? 'demos.rehearsal.end' : 'demos.run.wrap_up')}</Button>
              : <Button size="sm" disabled={paused} onClick={() => goTo(index + 1)} className="min-w-0 max-w-[420px]"><ArrowRight className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{t('demos.run.next', { title: steps[index + 1]!.title })}</span></Button>}
          </div>
        </section>

        {isWidest && pinnedCards}

        {isWide
          ? toolsOpen ? <RunDock pinned={pinned} open={drawer} onPick={pickPanel} onFold={foldTools} /> : <RunEdgeButton onOpen={() => setToolsOpen(true)} />
          : <RunDock pinned={pinned} open={drawer} onPick={pickPanel} />}
        {drawer && !pinned.includes(drawer) && (!isWide || toolsOpen) && (
          <RunPanelCard panel={drawer} mode="drawer" onPin={() => pinPanel(drawer)} onClose={() => setDrawer(null)} className="lg:absolute lg:right-12 lg:top-0 lg:z-10 lg:max-h-full lg:w-[350px] lg:overflow-y-auto lg:shadow-2xl">
            {panelBody(drawer)}
          </RunPanelCard>
        )}
        {!isWide && pinnedCards}
      </div>

      {hidden && <PrivacyScreen onShow={() => setHidden(false)} />}

      {floatingWin && createPortal(
        hidden ? <PrivacyScreen mini onShow={() => setHidden(false)} /> : <MiniRunner
          title={rehearsal ? `${t('demos.rehearsal.name')} · ${demo.title}` : demo.title} step={step} index={index} total={steps.length} nextTitle={isLast ? null : steps[index + 1]!.title}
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
    </DemoRunStage>
  )
}
