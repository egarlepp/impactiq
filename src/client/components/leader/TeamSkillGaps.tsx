import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, CircleAlert, Hourglass, Minus, Target, ThumbsUp, TrendingDown, TrendingUp } from 'lucide-react'
import { api } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { levelBarTone } from '../../lib/assessmentTone.js'
import { AI_ASSESSMENT_MAX_LEVEL } from '../../../shared/aiAssessments.js'
import { SKILL_GAP_BELOW_LEVEL, SKILL_GAP_MIN_PEOPLE, SKILL_GAP_MIN_SCORED, SKILL_GAPS_SHOWN, totalSkillContent, type SkillAverage, type SkillGap, type TeamSkillGaps } from '../../../shared/skillGaps.js'
import { SkillContentPills } from '../skills/SkillContentPills.js'
import { Button } from '../ui/button.js'
import { cn } from '../../lib/utils.js'
import { CardHelp } from '../ui/card-help.js'
import { Spinner } from '../ui/spinner.js'
import { DashCard } from './dashboardUi.js'

// Team Skill Gaps (v1.621.0): the criteria the team is weakest at, on top of
// AI Assessment Scores, and which of them have nothing in Playbooks yet
// (v1.624.0). Team level: the server sends no name and no call.

interface Props { teamId: string; weeksBack: number; productIds: string[]; memberIds: string[] }

const MUTED = 'text-xs text-gray-500 dark:text-gray-400'

/** "14 calls, 9 demos", leaving out whichever there are none of. */
function useSources(): (s: Pick<SkillAverage, 'calls' | 'demos'>) => string {
  const { t } = useTranslation()
  return (s) => [
    s.calls > 0 ? t('skills.calls', { count: s.calls }) : null,
    s.demos > 0 ? t('skills.demos', { count: s.demos }) : null,
  ].filter((x): x is string => x !== null).join(', ')
}

function Change({ change }: { change: number | null }) {
  const { t } = useTranslation()
  if (change === null) return <p className={MUTED}>{t('leader.skill_gaps.change_none')}</p>
  if (change === 0) return <p className={`${MUTED} inline-flex items-center gap-1`}><Minus className="h-3 w-3" />{t('leader.skill_gaps.change_same')}</p>
  const up = change > 0
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <p className={`inline-flex items-center gap-1 text-xs ${up ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
      <Icon className="h-3 w-3 shrink-0" />
      {t(up ? 'leader.skill_gaps.change_up' : 'leader.skill_gaps.change_down', { change: Math.abs(change) })}
    </p>
  )
}

function GapRow({ gap, data }: { gap: SkillGap; data: TeamSkillGaps }) {
  const { t } = useTranslation()
  const sources = useSources()
  const counts = data.content?.[gap.key]
  return (
    <li className="grid gap-x-6 gap-y-2 border-t border-gray-100 py-3 first:border-t-0 first:pt-0 last:pb-0 dark:border-gray-800 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="min-w-0">
        <p className="break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{gap.name}</p>
        <p className={MUTED}>{gap.assessmentName}, {sources(gap)}</p>
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <div className="h-2 w-28 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
            <div className={`h-full rounded-full ${levelBarTone(gap.avgLevel)}`} style={{ width: `${(gap.avgLevel / AI_ASSESSMENT_MAX_LEVEL) * 100}%` }} />
          </div>
          <span className="text-sm tabular-nums text-gray-700 dark:text-gray-200">{t('leader.ai_assessments.level_of', { level: gap.avgLevel, max: AI_ASSESSMENT_MAX_LEVEL })}</span>
        </div>
        <Change change={gap.change} />
      </div>
      {counts && <div className="flex min-w-0 flex-wrap content-start items-start gap-1.5"><SkillContentPills counts={counts} canOpenPlaybooks={data.canOpenPlaybooks} /></div>}
    </li>
  )
}

type Shown = 'top' | 'all' | 'uncovered'

/** The weak skills, the first few until asked, with the ones nothing is written for one click away. */
function GapList({ data }: { data: TeamSkillGaps }) {
  const { t } = useTranslation()
  const [shown, setShown] = useState<Shown>('top')
  const { gaps, content } = data
  const uncovered = content ? gaps.filter((g) => { const c = content[g.key]; return !c || totalSkillContent(c) === 0 }) : []
  // New dates or people can leave nothing uncovered while the filter is on.
  const view: Shown = shown === 'uncovered' && uncovered.length === 0 ? 'top' : shown
  const rows = view === 'uncovered' ? uncovered : view === 'all' ? gaps : gaps.slice(0, SKILL_GAPS_SHOWN)
  const canExpand = view !== 'all' && rows.length < gaps.length
  const canCollapse = view === 'all' && gaps.length > SKILL_GAPS_SHOWN
  return (
    <>
      {content && (uncovered.length > 0
        ? (
          <button
            type="button"
            aria-pressed={view === 'uncovered'}
            onClick={() => setShown(view === 'uncovered' ? 'top' : 'uncovered')}
            className={cn('mb-3 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-left text-xs font-medium', view === 'uncovered'
              ? 'border-amber-700 bg-amber-700 text-white dark:border-amber-300 dark:bg-amber-300 dark:text-gray-900'
              : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60')}
          >
            <CircleAlert className="h-3.5 w-3.5 shrink-0" />{t('leader.skill_gaps.uncovered', { uncovered: uncovered.length, total: gaps.length })}
          </button>
        )
        : <p className="mb-3 inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5 shrink-0" />{t('leader.skill_gaps.all_covered')}</p>)}
      <ul>{rows.map((g) => <GapRow key={g.key} gap={g} data={data} />)}</ul>
      {(canExpand || canCollapse) && (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => setShown(canExpand ? 'all' : 'top')}>
          {canExpand ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          {canExpand ? t('leader.skill_gaps.show_all', { count: gaps.length }) : t('leader.skill_gaps.show_top', { count: SKILL_GAPS_SHOWN })}
        </Button>
      )}
    </>
  )
}

function Message({ icon: Icon, title, text }: { icon: typeof Hourglass; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-4 text-center">
      <Icon className="h-6 w-6 text-gray-400 dark:text-gray-500" />
      <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{title}</p>
      <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{text}</p>
    </div>
  )
}

export function TeamSkillGapsCard({ teamId, weeksBack, productIds, memberIds }: Props) {
  const { t } = useTranslation()
  const sources = useSources()
  const [data, setData] = useState<TeamSkillGaps | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const url = buildDashboardUrl('skill-gaps', { teamId, weeksBack, productIds, memberIds })

  useEffect(() => {
    let stale = false
    setLoading(true)
    void api.get<TeamSkillGaps>(url).then((res) => {
      if (stale) return
      setData(res.data ?? null)
      setError(res.data ? null : res.error ?? 'errors.network')
      setLoading(false)
    })
    return () => { stale = true }
  }, [url])

  const scored = data ? data.calls + data.demos : 0
  return (
    <DashCard
      title={t('leader.skill_gaps.title')}
      icon={Target}
      actions={<CardHelp card="skill_gaps" title={t('leader.skill_gaps.title')} values={{ level: SKILL_GAP_BELOW_LEVEL }} />}
      sub={data && scored > 0 ? t('leader.skill_gaps.sub', { sources: sources(data), people: t('skills.people', { count: data.people }) }) : undefined}
    >
      {loading && <div className="flex justify-center py-6"><Spinner className="h-5 w-5" /></div>}
      {!loading && error && <p className="flex items-center gap-1.5 text-sm text-red-700 dark:text-red-300"><AlertCircle className="h-4 w-4 shrink-0" />{t(error, { defaultValue: error })}</p>}
      {!loading && data && !data.enough && (
        <Message icon={Hourglass} title={t('leader.skill_gaps.few_title')} text={t('leader.skill_gaps.few_hint', { scored: SKILL_GAP_MIN_SCORED, people: SKILL_GAP_MIN_PEOPLE })} />
      )}
      {!loading && data && data.enough && (
        <>
          {data.gaps.length === 0
            ? <Message icon={CheckCircle2} title={t('leader.skill_gaps.none_title')} text={t('leader.skill_gaps.none_hint', { level: SKILL_GAP_BELOW_LEVEL, max: AI_ASSESSMENT_MAX_LEVEL })} />
            : <GapList data={data} />}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-gray-100 pt-3 dark:border-gray-800">
            {data.strongest && (
              <p className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300">
                <ThumbsUp className="h-4 w-4 shrink-0" />{t('leader.skill_gaps.strongest', { name: data.strongest.name, level: data.strongest.avgLevel, max: AI_ASSESSMENT_MAX_LEVEL })}
              </p>
            )}
            <p className={MUTED}>{t('leader.skill_gaps.footnote', { level: SKILL_GAP_BELOW_LEVEL, scored: SKILL_GAP_MIN_SCORED, people: SKILL_GAP_MIN_PEOPLE })}</p>
          </div>
        </>
      )}
    </DashCard>
  )
}
