import { useEffect, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle, CheckCircle2, CircleSlash, ClipboardCheck, FileText, GraduationCap, Lightbulb, Lock, PhoneCall, Quote, RefreshCw, Save, Sparkles,
  Star, ThumbsUp, TrendingUp,
} from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import { cn } from '../../lib/utils.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import {
  DEMO_LEADER_NOTE_MAX, DEMO_LEADER_SCORES,
  type DemoAssessmentView, type DemoCoachingPoint, type DemoCriterionView, type DemoRubricView,
} from '../../../shared/demoAssessment.js'
import { CARD, ERROR_BOX, INFO_PILL, MUTED_PILL, OK_PILL, WARN_PILL, formatDemoTime } from './demoUi.js'
import { BODY, LABEL, SECTION_TITLE } from './DemoTabs.js'
import { AttachTranscriptButton, DemoTranscriptCard, useDemoTranscript } from './DemoTranscript.js'
import { CoachingPatternsCard } from './CoachingPatternsCard.js'
import { demoTranscriptAttached } from '../../../shared/demoTranscript.js'

// The Coaching tab: the demo AI assessment. The presenter attaches the call
// transcript to the demo (a file, pasted text, or a provider call linked to
// the demo's activity; DemoTranscript.tsx, v1.583.0), runs it and reads what they did, what to do better and what they
// missed. Leaders also see the level per criterion and the scores, and give
// their own overall score. A teammate sees neither.

type Icon = ComponentType<{ className?: string }>
const MUTED = 'text-sm text-gray-500 dark:text-gray-400'
const TONE = {
  emerald: 'text-emerald-600 dark:text-emerald-400',
  amber: 'text-amber-600 dark:text-amber-400',
  sky: 'text-sky-600 dark:text-sky-400',
} as const

function QuoteLine({ text }: { text: string }) {
  return (
    <p className="mt-1 flex items-start gap-1.5 border-l-2 border-gray-200 pl-2 text-xs italic text-gray-500 dark:border-gray-600 dark:text-gray-400">
      <Quote className="mt-0.5 h-3 w-3 shrink-0" /><span className="min-w-0 break-words">{text}</span>
    </p>
  )
}

function Points({ icon: IconC, tone, title, points, empty }: { icon: Icon; tone: keyof typeof TONE; title: string; points: DemoCoachingPoint[]; empty: string }) {
  return (
    <section className={CARD}>
      <CardBar>
        <h3 className={SECTION_TITLE}><IconC className={cn('h-4 w-4', TONE[tone])} />{title}</h3>
      </CardBar>
      {points.length === 0
        ? <p className={MUTED}>{empty}</p>
        : (
          <ul className="flex flex-col gap-3">
            {points.map((p, i) => (
              <li key={i}>
                <p className={cn(BODY, 'break-words')}>{p.text}</p>
                {p.quote && <QuoteLine text={p.quote} />}
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

function levelTone(level: number): string {
  if (level >= 4) return OK_PILL
  if (level === 3) return INFO_PILL
  return WARN_PILL
}

function Criterion({ c }: { c: DemoCriterionView }) {
  const { t } = useTranslation()
  return (
    <li className="border-t border-gray-100 pt-3 first:border-t-0 first:pt-0 dark:border-gray-700">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{c.name}</p>
        {c.level !== undefined && c.level !== null && <span className={levelTone(c.level)}><Star className="h-3 w-3" />{t('demos.coaching.level', { level: c.level })}</span>}
        {!c.observed && <span className={MUTED_PILL}><CircleSlash className="h-3 w-3" />{t('demos.coaching.not_observed')}</span>}
        {c.weight !== undefined && <span className="text-xs text-gray-500 dark:text-gray-400">{t('demos.coaching.weight', { weight: c.weight })}</span>}
      </div>
      {c.rationale && <p className={cn(BODY, 'mt-1 break-words')}>{c.rationale}</p>}
      {c.coaching && (
        <p className="mt-1 flex items-start gap-1.5 text-sm text-indigo-800 dark:text-indigo-200">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="min-w-0 break-words">{c.coaching}</span>
        </p>
      )}
      {c.quotes.map((q, i) => <QuoteLine key={i} text={q} />)}
    </li>
  )
}

function Rubric({ rubric }: { rubric: DemoRubricView }) {
  const { t } = useTranslation()
  return (
    <section className={CARD}>
      <CardBar className="justify-start gap-2">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <ClipboardCheck className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="break-words">{rubric.name}</span>
        </h3>
        {rubric.scores && (
          <>
            <span className={INFO_PILL} title={t('demos.coaching.score_hint')}><Star className="h-3 w-3" />{t('demos.coaching.score', { score: rubric.scores.zeroed })}</span>
            <span className={MUTED_PILL} title={t('demos.coaching.score_observed_hint')}>
              <CheckCircle2 className="h-3 w-3" />
              {rubric.scores.observed === null ? t('demos.coaching.score_observed_none') : t('demos.coaching.score_observed', { score: rubric.scores.observed })}
            </span>
            {rubric.scores.notObservedCount > 0 && (
              <span className={MUTED_PILL}><CircleSlash className="h-3 w-3" />{t('demos.coaching.not_observed_count', { missing: rubric.scores.notObservedCount, total: rubric.scores.criteriaCount })}</span>
            )}
          </>
        )}
      </CardBar>
      <ul className="flex flex-col gap-3">{rubric.criteria.map((c, i) => <Criterion key={i} c={c} />)}</ul>
    </section>
  )
}

function LeaderScore({ demoId, view, onChange }: { demoId: string; view: DemoAssessmentView; onChange: (next: DemoAssessmentView) => void }) {
  const { t, i18n } = useTranslation()
  const [score, setScore] = useState<number | null>(view.leader?.score ?? null)
  const [note, setNote] = useState(view.leader?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    const res = await api.patch<DemoAssessmentView>(`/api/demos/${demoId}/assessment/leader`, { score, note })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    setSaved(true)
    onChange(res.data)
  }

  return (
    <section className={cn(CARD, 'border-indigo-200 dark:border-indigo-800')}>
      <CardBar>
        <h3 className={SECTION_TITLE}><Star className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.coaching.leader_title')}</h3>
      </CardBar>
      <p className={cn(MUTED, 'mb-3 flex items-start gap-1.5')}><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('demos.coaching.leader_hint')}</p>
      <div role="radiogroup" aria-label={t('demos.coaching.leader_title')} className="flex flex-wrap items-center gap-1.5">
        {DEMO_LEADER_SCORES.map((n) => (
          <button
            key={n} type="button" role="radio" aria-checked={score === n} title={t(`demos.coaching.leader_score.${n}`)}
            onClick={() => { setSaved(false); setScore(score === n ? null : n) }}
            className={cn(
              'inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-md border px-2 text-sm font-semibold transition-colors',
              score === n
                ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-400 dark:bg-indigo-500'
                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-700',
            )}
          >
            <Star className="h-3.5 w-3.5" />{n}
          </button>
        ))}
        <span className="ml-1 text-sm text-gray-600 dark:text-gray-300">{score === null ? t('demos.coaching.leader_score_none') : t(`demos.coaching.leader_score.${score}`)}</span>
      </div>
      <label className="mb-1 mt-3 block text-xs font-medium text-gray-700 dark:text-gray-300" htmlFor="demo-leader-note">{t('demos.coaching.leader_note')}</label>
      <Textarea id="demo-leader-note" rows={3} value={note} maxLength={DEMO_LEADER_NOTE_MAX} placeholder={t('demos.coaching.leader_note_placeholder')} onChange={(e) => { setSaved(false); setNote(e.target.value) }} />
      {error && <div className={cn(ERROR_BOX, 'mt-2')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void save()}><Save className="h-3.5 w-3.5" />{t('demos.coaching.leader_save')}</Button>
        {saved && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.review.saved')}</span>}
        {!saved && view.leader?.at && (
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {t('demos.coaching.leader_by', { name: view.leader.byName ?? t('demos.coaching.someone'), when: formatDemoTime(view.leader.at, i18n.language) })}
          </span>
        )}
      </div>
    </section>
  )
}

function RunPanel({ demoId, view, onChange }: { demoId: string; view: DemoAssessmentView; onChange: (next: DemoAssessmentView) => void }) {
  const { t } = useTranslation()
  const { view: transcript } = useDemoTranscript(demoId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blocked = view.blockedReason
  const attached = transcript ? demoTranscriptAttached(transcript) : false

  async function run() {
    setBusy(true)
    setError(null)
    const res = await api.post<DemoAssessmentView>(`/api/demos/${demoId}/assessment/run`, {})
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    onChange(res.data)
  }

  return (
    <>
      {transcript && attached && <DemoTranscriptCard demoId={demoId} view={transcript} className={CARD} />}
      <section className={CARD}>
        <CardBar>
          <h3 className={SECTION_TITLE}><Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{view.result ? t('demos.coaching.rerun_title') : t('demos.coaching.run_title')}</h3>
        </CardBar>
        <p className={cn(MUTED, 'mb-3')}>{attached ? t('demos.coaching.run_hint_attached') : t('demos.coaching.run_hint_attach_first')}</p>
        <p className={cn(MUTED, 'mb-3 flex items-start gap-1.5')}>
          <ClipboardCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {view.assigned.length > 0 ? t('demos.coaching.assigned', { names: view.assigned.map((a) => a.name).join(', ') }) : t('demos.coaching.none_assigned')}
        </p>
        {blocked && blocked !== 'not_owner'
          ? (
            <>
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(`demos.coaching.blocked.${blocked}`)}</span></div>
              {transcript && !attached && <div className="mt-3"><AttachTranscriptButton demoId={demoId} view={transcript} /></div>}
            </>
          )
          : (
            <>
              {error && <div className={cn(ERROR_BOX, 'mb-2')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
              <div className="flex flex-wrap items-center gap-2">
                {transcript && !attached && <AttachTranscriptButton demoId={demoId} view={transcript} />}
                <Button type="button" size="sm" variant={attached ? 'default' : 'outline'} disabled={busy || !attached} onClick={() => void run()}>
                  {busy ? <Spinner className="h-3.5 w-3.5" /> : view.result ? <RefreshCw className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {busy ? t('demos.coaching.running') : view.result ? t('demos.coaching.rerun') : t('demos.coaching.run')}
                </Button>
              </div>
            </>
          )}
      </section>
    </>
  )
}

export function DemoCoachingTab({ demo }: { demo: DemoDetail }) {
  const { t, i18n } = useTranslation()
  const [state, setState] = useState<{ id: string; view: DemoAssessmentView | null; error: string | null } | null>(null)
  const demoId = demo.id

  useEffect(() => {
    let stale = false
    void api.get<DemoAssessmentView>(`/api/demos/${demoId}/assessment`).then((res) => {
      if (!stale) setState({ id: demoId, view: res.data ?? null, error: res.data ? null : res.error ?? 'errors.network' })
    })
    return () => { stale = true }
  }, [demoId])

  if (!state || state.id !== demoId) return <div className={cn(CARD, 'flex justify-center py-8')}><Spinner /></div>
  if (state.error || !state.view) return <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(state.error ?? 'errors.network', { defaultValue: state.error ?? '' })}</span></div>
  const view = state.view
  const onChange = (next: DemoAssessmentView) => setState({ id: demoId, view: next, error: null })

  if (!view.visible) {
    return (
      <div className={cn(CARD, 'flex flex-col items-center gap-2 py-8 text-center')}>
        <Lock className="h-7 w-7 text-indigo-500 dark:text-indigo-400" />
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('demos.coaching.hidden_title')}</p>
        <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('demos.coaching.hidden_hint', { name: demo.ownerName })}</p>
      </div>
    )
  }

  const result = view.result
  return (
    <div className="flex flex-col gap-3">
      {view.isOwner && (
        <p className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200">
          <GraduationCap className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.coaching.presenter_note')}</span>
        </p>
      )}
      {view.seesScores && (
        <p className="flex items-start gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.coaching.leader_note_banner', { name: demo.ownerName })}</span>
        </p>
      )}

      <CoachingPatternsCard demoId={demoId} ownerName={demo.ownerName} runAt={result?.runAt ?? null} />

      {!result && !view.isOwner && (
        <div className={cn(CARD, 'flex flex-col items-center gap-2 py-8 text-center')}>
          <GraduationCap className="h-7 w-7 text-indigo-500 dark:text-indigo-400" />
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('demos.coaching.empty_title')}</p>
          <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('demos.coaching.empty_leader_hint', { name: demo.ownerName })}</p>
        </div>
      )}

      {result && (
        <>
          <section className={CARD}>
            <CardBar>
              <h3 className={SECTION_TITLE}><GraduationCap className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.coaching.summary_title')}</h3>
            </CardBar>
            {result.analysis.summary ? <p className={cn(BODY, 'whitespace-pre-wrap break-words')}>{result.analysis.summary}</p> : <p className={MUTED}>{t('demos.coaching.summary_empty')}</p>}
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
              <span className="inline-flex items-center gap-1">
                {result.source === 'calls' ? <PhoneCall className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                {result.source === 'calls' ? t('demos.coaching.source_calls') : result.sourceName ? t('demos.coaching.source_file', { name: result.sourceName }) : t('demos.coaching.source_paste')}
              </span>
              <span>{t('demos.coaching.run_by', { name: result.runByName ?? t('demos.coaching.someone'), when: formatDemoTime(result.runAt, i18n.language) })}</span>
              <span className="inline-flex items-center gap-1"><Sparkles className="h-3 w-3" />{t('demos.coaching.ai_written')}</span>
            </p>
            {result.truncated && <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('demos.coaching.truncated')}</p>}
          </section>
          <Points icon={ThumbsUp} tone="emerald" title={t('demos.coaching.strengths_title')} points={result.analysis.strengths} empty={t('demos.coaching.points_empty')} />
          <Points icon={TrendingUp} tone="amber" title={t('demos.coaching.improvements_title')} points={result.analysis.improvements} empty={t('demos.coaching.points_empty')} />
          <Points icon={Lightbulb} tone="sky" title={t('demos.coaching.missed_title')} points={result.analysis.missed} empty={t('demos.coaching.points_empty')} />
          {result.rubrics.length > 0 && <p className={cn(LABEL, 'mt-1')}>{t('demos.coaching.criteria_title')}</p>}
          {result.rubrics.map((r, i) => <Rubric key={i} rubric={r} />)}
          {view.seesScores && <LeaderScore key={result.runAt} demoId={demoId} view={view} onChange={onChange} />}
        </>
      )}

      {view.isOwner && <RunPanel demoId={demoId} view={view} onChange={onChange} />}
    </div>
  )
}
