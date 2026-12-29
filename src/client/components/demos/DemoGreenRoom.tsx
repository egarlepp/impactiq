import { useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Clock, ClockAlert, Drama, ListChecks, Play } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { useIsMobile } from '../../hooks/useIsMobile.js'
import { meetingCountdown, NOTES_PLACE_STORAGE_KEY, NOTES_PLACES, readNotesPlace, runTones, type NotesPlace } from '../../../shared/demoRunView.js'
import { groupStepsByUseCase } from '../../../shared/demoUseCases.js'
import { canRehearse } from '../../../shared/demoRehearsal.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import { ERROR_BOX, formatDemoTime } from './demoUi.js'
import { DemoStartFacts } from './DemoStartFacts.js'
import { DemoRunStage, StageMenuButton } from './DemoRunStage.js'
import { toneClass } from './demoRunUi.js'

// The Green room (v1.636.0): where Start Demo lands before the clock starts. It
// shows the line the demo opens with, asks where the presenter wants their
// notes, and lists what to check before sharing the screen. The notes choice is
// kept in the browser; the ticks are not kept at all.

const CHIP = 'inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 py-1 text-sm font-medium'
const HEAD = 'text-[15px] font-semibold text-[#9db8ff]'
const START = 'flex min-h-16 flex-1 items-center justify-center gap-2 rounded-lg px-2 text-[15px] font-bold leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60'
const CHECKS = ['notifications', 'windows', 'product'] as const

/** A small drawing of where the notes go. */
function PlacePicture({ place }: { place: NotesPlace }) {
  return (
    <svg aria-hidden="true" width="92" height="56" viewBox="0 0 92 56" fill="none" stroke="currentColor" strokeWidth="2">
      {place === 'page' && <><rect x="14" y="4" width="64" height="42" rx="4" /><path d="M14 13h64M22 22h30M22 30h44M22 38h20" /></>}
      {place === 'window' && <><rect x="3" y="10" width="40" height="30" rx="4" /><rect x="49" y="10" width="40" height="30" rx="4" /><path d="M56 19h18M56 26h26M56 33h12M16 48h14M62 48h14" /></>}
      {place === 'floating' && <><rect x="14" y="4" width="64" height="42" rx="4" /><rect x="48" y="22" width="26" height="20" rx="2" fill="currentColor" /></>}
    </svg>
  )
}

export function DemoGreenRoom({ demo, ownWindow, starting, error, floatingSupported, onStart }: {
  demo: DemoDetail
  /** Already in the presenter view's own window, so there is nothing to choose. */
  ownWindow: boolean
  starting: boolean
  error: string | null
  floatingSupported: boolean
  /** `rehearse` opens the same view on a run that is never saved. */
  onStart: (place: NotesPlace, rehearse: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const isMobile = useIsMobile()
  const group = useId()
  const [chosen, setChosen] = useState<NotesPlace>(() => {
    try { return readNotesPlace(window.localStorage.getItem(NOTES_PLACE_STORAGE_KEY)) } catch { return 'page' }
  })
  const choose = (place: NotesPlace) => {
    setChosen(place)
    try { window.localStorage.setItem(NOTES_PLACE_STORAGE_KEY, place) } catch { /* storage is off: the choice lasts until a reload */ }
  }
  const canChoose = !ownWindow && !isMobile
  const place: NotesPlace = !canChoose || (chosen === 'floating' && !floatingSupported) ? 'page' : chosen

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  // Gone 30 minutes before the meeting, so the two buttons can't be mixed up when it counts.
  const rehearse = canRehearse(demo.scheduledStart, now)
  const countdown = meetingCountdown(demo.scheduledStart, demo.meetingMinutes, now)

  const { steps, plannedMinutes, budgetMinutes } = demo.plan
  const over = budgetMinutes !== null && plannedMinutes > budgetMinutes
  const groups = useMemo(() => groupStepsByUseCase(steps, demo.useCases), [steps, demo.useCases])
  const tones = useMemo(() => runTones(groups), [groups])
  const opening = steps[0]?.talkTrack[0]

  return (
    <DemoRunStage className="gap-8 sm:px-8 sm:pb-8 lg:px-12" overlay={<div aria-hidden="true" className="demo-head-world pointer-events-none absolute inset-0 -z-10 opacity-15!" />}>
      <div className="flex flex-wrap items-center gap-2.5 text-white">
        {!ownWindow && <StageMenuButton />}
        <Link to={`/demos/${demo.id}`} className="inline-flex h-10 items-center gap-2 rounded-md border border-white/30 px-4 text-sm font-medium hover:bg-white/10"><ArrowLeft className="h-4 w-4" />{t('demos.run.back_to_demo')}</Link>
        <span className="flex-1" />
        {countdown && (
          <span className={cn(CHIP, 'border-white/30 bg-white/10')}>
            <Clock className="h-4 w-4 shrink-0" />
            {countdown.kind === 'in' ? t('demos.green_room.starts_in', { minutes: countdown.minutes })
              : countdown.kind === 'ago' ? t('demos.green_room.started_ago', { minutes: countdown.minutes })
                : countdown.kind === 'now' ? t('demos.green_room.starts_now')
                  : formatDemoTime(demo.scheduledStart!, i18n.language)}
          </span>
        )}
        {steps.length > 0 && (over
          ? <span className={cn(CHIP, 'border-[#fcd98a]/50 bg-[#fcd98a]/10 text-[#fcd98a]')} title={t('demos.green_room.over_hint')}><ClockAlert className="h-4 w-4 shrink-0" />{t('demos.green_room.over', { planned: plannedMinutes, budget: budgetMinutes })}</span>
          : <span className={cn(CHIP, 'border-white/30 bg-white/10')}><ListChecks className="h-4 w-4 shrink-0" />{t('demos.plan.steps_minutes', { count: steps.length, minutes: plannedMinutes })}</span>)}
      </div>

      <div className="flex flex-1 flex-col gap-10 text-white lg:flex-row lg:items-center lg:gap-12">
        <div className="min-w-0 lg:flex-1">
          <DemoStartFacts demo={demo} />
          <h1 className="mt-2 break-words text-3xl font-bold leading-tight tracking-tight sm:text-4xl xl:text-5xl">{demo.title}</h1>
          {opening && (
            <div className="mt-7">
              <h2 className={HEAD}>{t('demos.green_room.opens_with')}</h2>
              <p className="mt-2 max-w-[780px] text-xl leading-relaxed xl:text-2xl xl:leading-relaxed">{opening}</p>
            </div>
          )}
          {canChoose && steps.length > 0 && (
            <fieldset className="mt-8 max-w-[780px]">
              <legend className={cn(HEAD, 'mb-3')}>{t('demos.green_room.where')}</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {NOTES_PLACES.map((p) => {
                  const off = p === 'floating' && !floatingSupported
                  return (
                    <label
                      key={p}
                      className={cn(
                        'flex flex-col items-start gap-1.5 rounded-xl border-2 p-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-white',
                        place === p ? 'border-white bg-white/20' : 'border-white/25 bg-white/5', off ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-white/60',
                      )}
                    >
                      <input type="radio" name={group} value={p} checked={place === p} disabled={off} onChange={() => choose(p)} className="sr-only" />
                      <PlacePicture place={p} />
                      <span className="font-bold">{t(`demos.green_room.place.${p}`)}</span>
                      <span className="text-[13px] leading-snug text-[#d7e0f5]">{off ? t('demos.run.floating_unsupported') : t(`demos.green_room.place_when.${p}`)}</span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )}
        </div>

        <aside className="flex w-full flex-col gap-4 rounded-2xl border border-white/20 bg-white/8 p-6 lg:w-[360px] lg:shrink-0 xl:w-[420px]">
          {steps.length === 0
            ? <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.run.no_steps')}</span></div>
            : (
              <>
                <h2 className="text-lg font-semibold">{t('demos.green_room.before')}</h2>
                <ul className="divide-y divide-white/15">
                  {CHECKS.map((c) => (
                    <li key={c}>
                      <label className="flex cursor-pointer items-start gap-3 py-3 text-[15px] leading-snug">
                        <input type="checkbox" className="peer mt-px h-[18px] w-[18px] shrink-0 accent-white" />
                        <span className="peer-checked:text-white/60 peer-checked:line-through">{t(`demos.green_room.check.${c}`)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                {error && <div role="alert" className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
                <div className="flex gap-2.5">
                  {rehearse && (
                    <button type="button" disabled={starting} onClick={() => onStart(place, true)} className={cn(START, 'border border-white/50 text-white hover:bg-white/10')}>
                      <Drama className="h-5 w-5 shrink-0" />{t('demos.rehearsal.start')}
                    </button>
                  )}
                  <button type="button" disabled={starting} onClick={() => onStart(place, false)} className={cn(START, 'bg-white text-[#142d6b] hover:bg-white/90', !rehearse && 'text-lg')}>
                    <Play className="h-5 w-5 shrink-0" />{t('demos.run.start')}
                  </button>
                </div>
                <p className="text-center text-sm text-[#d7e0f5]">{t(!rehearse ? 'demos.green_room.start_note' : demo.scheduledStart ? 'demos.rehearsal.note_meeting' : 'demos.rehearsal.note')}</p>
              </>
            )}
        </aside>
      </div>

      {steps.length > 0 && (
        <ol aria-label={t('demos.run.steps_label')} className="hidden gap-1 sm:flex">
          {groups.flatMap((g) => g.steps.map((s) => (
            <li
              key={s.id} title={[s.title, g.useCase?.title, t('demos.minutes', { count: s.durationMinutes })].filter(Boolean).join(' · ')} style={{ flex: `${s.durationMinutes} 1 0` }}
              className={cn('min-w-0 border-t-4 border-[var(--run-mark)] pt-2 text-[13px] leading-snug text-[#d7e0f5]', toneClass(g.useCase ? tones.get(g.useCase.id) ?? 0 : 0))}
            >
              <span className="block truncate">{s.title}</span>
              <b className="block truncate text-white">{t('demos.minutes', { count: s.durationMinutes })}</b>
            </li>
          )))}
        </ol>
      )}
    </DemoRunStage>
  )
}
