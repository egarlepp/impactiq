import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, ClipboardPaste, Info, RefreshCw } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import type { DemoDetail, DemoSummary } from '../../../shared/demoRecord.js'
import { formatRunClock, runElapsedSeconds, summarizeRun, type DemoRun, type DemoRunView } from '../../../shared/demoRun.js'
import {
  DEMO_WRAPUP_DEFAULT_PARTS, buildWrapupText, demoCanWrapUp, wrapupEffortHours,
  type DemoWrapupContent, type DemoWrapupPart, type DemoWrapupResult,
} from '../../../shared/demoWrapup.js'
import { CARD, ERROR_BOX, OK_PILL, formatDemoTime } from './demoUi.js'
import { BODY, LABEL, SECTION_TITLE } from './DemoTabs.js'

// The wrap-up into the activity, on the Review tab, for the demo's owner once
// the run ended or the review has its outcome. They tick what goes in, read the
// text and click: it is added to the linked activity's notes (and replaces the
// text added last time), and the activity's hours are set from the time
// presented only when they ask. The presenter's step notes start unticked,
// because activity notes are read by the team and go to the CRM.

const CHECK = 'h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900'

export function DemoWrapupCard({ demo, onSaved }: { demo: DemoDetail; onSaved: (saved: DemoSummary) => void }) {
  const { t, i18n } = useTranslation()
  const [run, setRun] = useState<DemoRun | null>(null)
  const [parts, setParts] = useState<DemoWrapupPart[]>([...DEMO_WRAPUP_DEFAULT_PARTS])
  const [setHours, setSetHours] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<DemoWrapupResult | null>(null)
  const started = demo.runStartedAt

  useEffect(() => {
    if (!started) { setRun(null); return }
    let cancelled = false
    void api.get<DemoRunView>(`/api/demos/${encodeURIComponent(demo.id)}/run`).then((res) => {
      if (!cancelled && res.data) setRun(res.data.run)
    })
    return () => { cancelled = true }
  }, [demo.id, started, demo.runEndedAt])

  const ended = run?.endedAt ? run : null
  const sum = useMemo(() => (ended ? summarizeRun(demo.plan.steps, ended.state) : null), [ended, demo.plan.steps])
  const mentioned = ended ? demo.competitors.filter((c) => ended.state.competitorIds.includes(c.id)) : []
  const noted = ended ? demo.plan.steps.filter((s) => ended.state.stepNotes[s.id]?.trim()) : []
  const followUps = demo.followUps.filter((f) => f.text.trim())

  // Only the parts that have something to say are offered.
  const available: DemoWrapupPart[] = [
    ...(demo.outcome ? ['outcome' as const] : []),
    ...(demo.outcomeSummary.trim() ? ['summary' as const] : []),
    ...(demo.nextStep.trim() ? ['nextStep' as const] : []),
    ...(followUps.length > 0 ? ['followUps' as const] : []),
    ...(ended ? ['run' as const] : []),
    ...(mentioned.length > 0 ? ['competitors' as const] : []),
    ...(noted.length > 0 ? ['stepNotes' as const] : []),
  ]
  const on = (p: DemoWrapupPart) => available.includes(p) && parts.includes(p)
  const names = (list: { title: string }[]) => list.map((s) => s.title).join(', ')

  const content: DemoWrapupContent = {
    heading: t('demos.wrapup.text.heading', { title: demo.title }),
    lines: [
      { label: t('demos.wrapup.text.products'), value: demo.products.map((p) => p.name).join(', ') },
      ...(on('outcome') && demo.outcome ? [{ label: t('demos.review.outcome_label'), value: t(`demos.review.outcome.${demo.outcome}`) }] : []),
      ...(on('summary') ? [{ label: t('demos.review.summary_label'), value: demo.outcomeSummary }] : []),
      ...(on('nextStep') ? [{ label: t('demos.review.next_step_label'), value: demo.nextStep }] : []),
      ...(on('run') && ended && sum ? [
        { label: t('demos.run.summary_time'), value: t('demos.wrapup.text.presented', { time: formatRunClock(runElapsedSeconds(ended)), minutes: sum.plannedMinutes }) },
        { label: t('demos.run.summary_shown'), value: names(sum.shown) },
        { label: t('demos.run.summary_skipped'), value: names(sum.skipped) },
        { label: t('demos.run.summary_not_reached'), value: names(sum.notReached) },
      ] : []),
      ...(on('competitors') ? [{ label: t('demos.run.summary_competitors'), value: mentioned.map((c) => c.competitor).join(', ') }] : []),
    ],
    lists: [
      ...(on('followUps') ? [{ label: t('demos.review.follow_ups_label'), items: followUps.map((f) => `${f.done ? '✓ ' : ''}${f.text}${f.due ? ` (${f.due})` : ''}`) }] : []),
      ...(on('stepNotes') && ended ? [{ label: t('demos.wrapup.text.step_notes'), items: noted.map((s) => `${s.title}: ${ended.state.stepNotes[s.id]}`) }] : []),
    ],
  }
  const text = buildWrapupText(content)
  const presentedHours = ended ? wrapupEffortHours(runElapsedSeconds(ended)) : null

  if (!demo.isOwner || !demoCanWrapUp(demo)) return null

  const toggle = (p: DemoWrapupPart) => { setResult(null); setParts((list) => (list.includes(p) ? list.filter((x) => x !== p) : [...list, p])) }

  async function add() {
    setBusy(true)
    setError(null)
    const res = await api.post<DemoWrapupResult>(`/api/demos/${encodeURIComponent(demo.id)}/wrapup`, {
      text,
      ...(setHours && presentedHours !== null ? { effortHours: presentedHours } : {}),
    })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    setResult(res.data)
    onSaved({ ...demo, wrappedUpAt: res.data.wrappedUpAt, effortHours: res.data.effortHours })
  }

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={cn(SECTION_TITLE, 'mb-0 min-w-0 flex-1')}><ClipboardPaste className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.wrapup.title')}</h3>
        {demo.wrappedUpAt && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.wrapup.added', { when: formatDemoTime(demo.wrappedUpAt, i18n.language) })}</span>}
      </div>
      {!demo.activityId ? (
        <p className="mt-2 flex items-start gap-2 text-sm text-gray-500 dark:text-gray-400"><Info className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.wrapup.no_activity')}</span></p>
      ) : (
        <>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{t('demos.wrapup.hint')}</p>
          <fieldset className="mt-3">
            <legend className={LABEL}>{t('demos.wrapup.include')}</legend>
            <div className="mt-1.5 grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {available.map((p) => (
                <label key={p} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" className={cn(CHECK, 'mt-0.5')} checked={parts.includes(p)} onChange={() => toggle(p)} />
                  <span className="min-w-0">
                    {t(`demos.wrapup.part.${p}`)}
                    {p === 'stepNotes' && <span className="block text-xs text-gray-500 dark:text-gray-400">{t('demos.wrapup.step_notes_hint')}</span>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {presentedHours !== null && (
            <label className="mt-3 flex items-start gap-2 border-t border-gray-200 pt-3 text-sm text-gray-700 dark:border-gray-700 dark:text-gray-300">
              <input type="checkbox" className={cn(CHECK, 'mt-0.5')} checked={setHours} onChange={(e) => { setResult(null); setSetHours(e.target.checked) }} />
              <span className="min-w-0">
                {t('demos.wrapup.hours_label', { hours: presentedHours })}
                <span className="block text-xs text-gray-500 dark:text-gray-400">{t('demos.wrapup.hours_hint', { current: demo.effortHours ?? 0 })}</span>
              </span>
            </label>
          )}
          <div className="mt-3">
            <p className={LABEL}>{t('demos.wrapup.preview')}</p>
            <pre className={cn(BODY, 'mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-gray-200 bg-gray-50 p-2.5 font-sans dark:border-gray-700 dark:bg-gray-900/40')}>{text}</pre>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.wrapup.saved_review_hint')}</p>
          </div>
          {error && <div className={cn(ERROR_BOX, 'mt-3')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => void add()}>
              {demo.wrappedUpAt ? <RefreshCw className="h-3.5 w-3.5" /> : <ClipboardPaste className="h-3.5 w-3.5" />}
              {t(demo.wrappedUpAt ? 'demos.wrapup.update' : 'demos.wrapup.add')}
            </Button>
            {result && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t(result.resynced ? 'demos.wrapup.done_resynced' : 'demos.wrapup.done')}</span>}
          </div>
        </>
      )}
    </section>
  )
}
