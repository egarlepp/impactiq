import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, ClipboardPaste, EyeOff, FileText, Info, PencilLine, PhoneCall, RefreshCw, Sparkles, Upload, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import type { DemoDetail, DemoSummary } from '../../../shared/demoRecord.js'
import { DEMO_TRANSCRIPT_MAX_CHARS, DEMO_TRANSCRIPT_MIN_CHARS, DEMO_TRANSCRIPT_NAME_MAX } from '../../../shared/demoAssessment.js'
import { DEMO_OUTCOME_KEYS, isDemoOutcomeKey } from '../../../shared/demoReview.js'
import { formatRunClock, runElapsedSeconds, summarizeRun, type DemoRun, type DemoRunView } from '../../../shared/demoRun.js'
import {
  DEMO_WRAPUP_PARTS, DEMO_WRAPUP_TEXT_MAX, buildWrapupText, demoCanWrapUp, isWrapupFillPart, wrapupEffortHours,
  type DemoWrapupContent, type DemoWrapupFillPart, type DemoWrapupFillResult, type DemoWrapupPart, type DemoWrapupResult, type DemoWrapupView,
} from '../../../shared/demoWrapup.js'
import { CARD, ERROR_BOX, INFO_PILL, MUTED_PILL, OK_PILL, WARN_PILL, formatDemoTime } from './demoUi.js'
import { BODY, LABEL, SECTION_TITLE } from './DemoTabs.js'

// The wrap-up into the activity, on the Review tab, for the demo's owner once
// the run ended or the review has its outcome. Two ways to fill it:
// - Manual: ticking a part opens its field, filled in from the review and the
//   run, and the owner edits it.
// - From a transcript: the owner ticks parts, picks a transcript (the calls
//   linked to the activity, a pasted one or a file) and clicks once. One AI
//   call drafts the ticked fields, which they then edit like any other.
// Either way the text below is built from the fields and nothing reaches the
// activity until they click Add. The presenter's step notes start unticked,
// because activity notes are read by the team and go to the CRM.

const CHECK = 'h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900'
const MODE = 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors'
const MODE_ON = 'bg-indigo-600 text-white dark:bg-indigo-500'
const MODE_OFF = 'bg-white text-gray-700 hover:bg-gray-50 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800'
const NOTICE = 'flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'

type Mode = 'manual' | 'transcript'
type Values = Record<DemoWrapupPart, string>

const lines = (s: string): string[] => s.split('\n').map((l) => l.trim()).filter(Boolean)

export function DemoWrapupCard({ demo, onSaved }: { demo: DemoDetail; onSaved: (saved: DemoSummary) => void }) {
  const { t, i18n } = useTranslation()
  const fileInput = useRef<HTMLInputElement>(null)
  const [run, setRun] = useState<DemoRun | null>(null)
  const [view, setView] = useState<DemoWrapupView | null>(null)
  const [mode, setMode] = useState<Mode>('manual')
  // What the owner typed or the AI drafted, and what they ticked; anything not in here follows the review and the run.
  const [edits, setEdits] = useState<Partial<Values>>({})
  const [ticks, setTicks] = useState<Partial<Record<DemoWrapupPart, boolean>>>({})
  const [drafted, setDrafted] = useState<DemoWrapupFillPart[]>([])
  const [truncated, setTruncated] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [filling, setFilling] = useState(false)
  const [fillError, setFillError] = useState<string | null>(null)
  const [setHours, setSetHours] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<DemoWrapupResult | null>(null)
  const started = demo.runStartedAt
  const shown = demo.isOwner && demoCanWrapUp(demo) && !!demo.activityId

  useEffect(() => {
    if (!started) { setRun(null); return }
    let cancelled = false
    void api.get<DemoRunView>(`/api/demos/${encodeURIComponent(demo.id)}/run`).then((res) => {
      if (!cancelled && res.data) setRun(res.data.run)
    })
    return () => { cancelled = true }
  }, [demo.id, started, demo.runEndedAt])

  useEffect(() => {
    if (!shown) { setView(null); return }
    let cancelled = false
    void api.get<DemoWrapupView>(`/api/demos/${encodeURIComponent(demo.id)}/wrapup`).then((res) => {
      if (!cancelled && res.data) setView(res.data)
    })
    return () => { cancelled = true }
  }, [demo.id, shown])

  const ended = run?.endedAt ? run : null
  const defaults: Values = useMemo(() => {
    const sum = ended ? summarizeRun(demo.plan.steps, ended.state) : null
    const names = (list: { title: string }[]) => list.map((s) => s.title).join(', ')
    const line = (label: string, value: string) => (value ? `${label}: ${value}` : '')
    return {
      outcome: demo.outcome ?? '',
      summary: demo.outcomeSummary.trim(),
      nextStep: demo.nextStep.trim(),
      followUps: demo.followUps.filter((f) => f.text.trim()).map((f) => `${f.done ? '✓ ' : ''}${f.text.trim()}${f.due ? ` (${f.due})` : ''}`).join('\n'),
      run: ended && sum ? [
        line(t('demos.run.summary_time'), t('demos.wrapup.text.presented', { time: formatRunClock(runElapsedSeconds(ended)), minutes: sum.plannedMinutes })),
        line(t('demos.run.summary_shown'), names(sum.shown)),
        line(t('demos.run.summary_skipped'), names(sum.skipped)),
        line(t('demos.run.summary_not_reached'), names(sum.notReached)),
      ].filter(Boolean).join('\n') : '',
      competitors: ended ? demo.competitors.filter((c) => ended.state.competitorIds.includes(c.id)).map((c) => c.competitor).join(', ') : '',
      stepNotes: ended ? demo.plan.steps.filter((s) => ended.state.stepNotes[s.id]?.trim()).map((s) => `${s.title}: ${ended.state.stepNotes[s.id]!.trim()}`).join('\n') : '',
    }
  }, [demo, ended, t])

  const value = (p: DemoWrapupPart): string => edits[p] ?? defaults[p]
  // A part starts ticked when it has something to say, except the presenter's own step notes.
  const on = (p: DemoWrapupPart): boolean => ticks[p] ?? (p !== 'stepNotes' && defaults[p] !== '')
  const outcome = value('outcome')

  const content: DemoWrapupContent = {
    heading: t('demos.wrapup.text.heading', { title: demo.title }),
    lines: [
      { label: t('demos.wrapup.text.products'), value: demo.products.map((p) => p.name).join(', ') },
      ...(on('outcome') && isDemoOutcomeKey(outcome) ? [{ label: t('demos.review.outcome_label'), value: t(`demos.review.outcome.${outcome}`) }] : []),
      ...(on('summary') ? [{ label: t('demos.review.summary_label'), value: value('summary') }] : []),
      ...(on('nextStep') ? [{ label: t('demos.review.next_step_label'), value: value('nextStep') }] : []),
      ...(on('competitors') ? [{ label: t('demos.run.summary_competitors'), value: value('competitors') }] : []),
    ],
    blocks: on('run') ? [value('run')] : [],
    lists: [
      ...(on('followUps') ? [{ label: t('demos.review.follow_ups_label'), items: lines(value('followUps')) }] : []),
      ...(on('stepNotes') ? [{ label: t('demos.wrapup.text.step_notes'), items: lines(value('stepNotes')) }] : []),
    ],
  }
  const text = buildWrapupText(content)
  const presentedHours = ended ? wrapupEffortHours(runElapsedSeconds(ended)) : null

  if (!demo.isOwner || !demoCanWrapUp(demo)) return null

  const toggle = (p: DemoWrapupPart) => { setResult(null); setTicks((m) => ({ ...m, [p]: !on(p) })) }
  const edit = (p: DemoWrapupPart, v: string) => { setResult(null); setEdits((m) => ({ ...m, [p]: v })) }

  const fillParts = DEMO_WRAPUP_PARTS.filter((p): p is DemoWrapupFillPart => isWrapupFillPart(p) && on(p))
  const tooLong = transcript.length > DEMO_TRANSCRIPT_MAX_CHARS
  const tooShort = transcript.trim().length < DEMO_TRANSCRIPT_MIN_CHARS
  const blocked = view?.blockedReason && view.blockedReason !== 'not_owner' ? view.blockedReason : null

  async function pickFile(file: File | undefined) {
    if (!file) return
    setFillError(null)
    // A transcript is text: refuse anything far beyond the limit before reading it.
    if (file.size > DEMO_TRANSCRIPT_MAX_CHARS * 4) { setFillError('demos.coaching.file_too_large'); return }
    setTranscript(await file.text())
    setFileName(file.name.slice(0, DEMO_TRANSCRIPT_NAME_MAX))
  }

  async function fill(source: 'upload' | 'calls') {
    if (fillParts.length === 0) return
    setFilling(true)
    setFillError(null)
    const res = await api.post<DemoWrapupFillResult>(`/api/demos/${encodeURIComponent(demo.id)}/wrapup/fill`, {
      source, parts: fillParts, ...(source === 'upload' ? { transcript } : {}),
    })
    setFilling(false)
    if (!res.data) { setFillError(res.error ?? 'errors.network'); return }
    const f = res.data.fields
    setResult(null)
    setEdits((m) => ({
      ...m,
      ...(f.outcome !== undefined ? { outcome: f.outcome ?? '' } : {}),
      ...(f.summary !== undefined ? { summary: f.summary } : {}),
      ...(f.nextStep !== undefined ? { nextStep: f.nextStep } : {}),
      ...(f.followUps !== undefined ? { followUps: f.followUps.join('\n') } : {}),
      ...(f.competitors !== undefined ? { competitors: f.competitors.join(', ') } : {}),
    }))
    setDrafted(fillParts)
    setTruncated(res.data.truncated)
    setTranscript('')
    setFileName(null)
  }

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

  function field(p: DemoWrapupPart) {
    const id = `demo-wrapup-${p}`
    const label = t(`demos.wrapup.part.${p}`)
    if (p === 'outcome') {
      return (
        <Select id={id} aria-label={label} value={outcome} onChange={(e) => edit(p, e.target.value)}>
          <option value="">{t('demos.review.outcome_none')}</option>
          {DEMO_OUTCOME_KEYS.map((k) => <option key={k} value={k}>{t(`demos.review.outcome.${k}`)}</option>)}
        </Select>
      )
    }
    if (p === 'nextStep' || p === 'competitors') {
      return <Input id={id} aria-label={label} value={value(p)} maxLength={300} placeholder={t(`demos.wrapup.placeholder.${p}`)} onChange={(e) => edit(p, e.target.value)} />
    }
    return <Textarea id={id} aria-label={label} rows={p === 'summary' ? 3 : 4} value={value(p)} maxLength={DEMO_WRAPUP_TEXT_MAX} placeholder={t(`demos.wrapup.placeholder.${p}`)} onChange={(e) => edit(p, e.target.value)} />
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
          <div className="mt-3 inline-flex overflow-hidden rounded-md border border-gray-300 dark:border-gray-600" role="group" aria-label={t('demos.wrapup.mode_label')}>
            <button type="button" aria-pressed={mode === 'manual'} className={cn(MODE, mode === 'manual' ? MODE_ON : MODE_OFF)} onClick={() => setMode('manual')}>
              <PencilLine className="h-3.5 w-3.5" />{t('demos.wrapup.mode.manual')}
            </button>
            <button type="button" aria-pressed={mode === 'transcript'} className={cn(MODE, 'border-l border-gray-300 dark:border-gray-600', mode === 'transcript' ? MODE_ON : MODE_OFF)} onClick={() => setMode('transcript')}>
              <Sparkles className="h-3.5 w-3.5" />{t('demos.wrapup.mode.transcript')}
            </button>
          </div>
          <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">{t(mode === 'manual' ? 'demos.wrapup.mode_hint.manual' : 'demos.wrapup.mode_hint.transcript')}</p>

          {mode === 'transcript' && (
            <div className="mt-3 rounded-md border border-indigo-200 bg-indigo-50/50 p-3 dark:border-indigo-900 dark:bg-indigo-950/20">
              {blocked ? (
                <div className={NOTICE}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(`demos.wrapup.blocked.${blocked}`)}</span></div>
              ) : !view ? (
                <Spinner className="h-4 w-4" />
              ) : (
                <>
                  <Textarea
                    rows={4} value={transcript} placeholder={t('demos.coaching.paste_placeholder')} aria-label={t('demos.coaching.paste_label')} disabled={filling}
                    onChange={(e) => { setTranscript(e.target.value); if (fileName) setFileName(null) }}
                  />
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                    {fileName && (
                      <span className={MUTED_PILL}>
                        <FileText className="h-3 w-3" />{fileName}
                        <button type="button" aria-label={t('demos.coaching.clear')} title={t('demos.coaching.clear')} onClick={() => { setTranscript(''); setFileName(null) }}><X className="h-3 w-3" /></button>
                      </span>
                    )}
                    <span className={cn(tooLong && 'font-semibold text-red-600 dark:text-red-400')}>{t('demos.coaching.chars', { used: transcript.length.toLocaleString(i18n.language), max: DEMO_TRANSCRIPT_MAX_CHARS.toLocaleString(i18n.language) })}</span>
                    <span className="inline-flex items-center gap-1"><EyeOff className="h-3 w-3" />{t('demos.coaching.not_stored')}</span>
                  </div>
                  {fillParts.length === 0 && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{t('demos.wrapup.fill_none_ticked')}</p>}
                  {fillError && <div className={cn(ERROR_BOX, 'mt-2')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(fillError, { defaultValue: fillError })}</span></div>}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input ref={fileInput} type="file" accept=".txt,.vtt,.srt,.md,text/plain,text/vtt" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = '' }} />
                    <Button type="button" size="sm" variant="outline" disabled={filling} onClick={() => fileInput.current?.click()}><Upload className="h-3.5 w-3.5" />{t('demos.coaching.upload')}</Button>
                    <Button type="button" size="sm" disabled={filling || tooShort || tooLong || fillParts.length === 0} onClick={() => void fill('upload')}>
                      {filling ? <Spinner className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                      {filling ? t('demos.coaching.running') : t('demos.wrapup.fill')}
                    </Button>
                    {view.callCount > 0 && (
                      <Button type="button" size="sm" variant="outline" disabled={filling || fillParts.length === 0} onClick={() => void fill('calls')} title={t('demos.wrapup.fill_calls_hint')}>
                        <PhoneCall className="h-3.5 w-3.5" />{t('demos.wrapup.fill_calls', { calls: view.callCount })}
                      </Button>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.wrapup.fill_hint')}</p>
                </>
              )}
            </div>
          )}

          {drafted.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className={INFO_PILL}><Sparkles className="h-3 w-3" />{t('demos.wrapup.drafted')}</span>
              {truncated && <span className={WARN_PILL}><AlertCircle className="h-3 w-3" />{t('demos.coaching.truncated')}</span>}
            </div>
          )}

          <fieldset className="mt-3">
            <legend className={LABEL}>{t('demos.wrapup.include')}</legend>
            <div className="mt-1.5 space-y-2.5">
              {DEMO_WRAPUP_PARTS.map((p) => (
                <div key={p}>
                  <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input type="checkbox" className={cn(CHECK, 'mt-0.5')} checked={on(p)} onChange={() => toggle(p)} />
                    <span className="min-w-0">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {t(`demos.wrapup.part.${p}`)}
                        {mode === 'transcript' && isWrapupFillPart(p) && <Sparkles className="h-3 w-3 text-indigo-500 dark:text-indigo-400" aria-label={t('demos.wrapup.fillable')} />}
                        {isWrapupFillPart(p) && drafted.includes(p) && on(p) && <span className={INFO_PILL}><Sparkles className="h-3 w-3" />{t('demos.wrapup.draft_pill')}</span>}
                      </span>
                      {p === 'stepNotes' && <span className="block text-xs text-gray-500 dark:text-gray-400">{t('demos.wrapup.step_notes_hint')}</span>}
                      {mode === 'transcript' && !isWrapupFillPart(p) && p === 'run' && <span className="block text-xs text-gray-500 dark:text-gray-400">{t('demos.wrapup.from_run_hint')}</span>}
                    </span>
                  </label>
                  {on(p) && <div className="ml-6 mt-1.5">{field(p)}</div>}
                </div>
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
