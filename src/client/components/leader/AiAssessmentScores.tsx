import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, ClipboardCheck, EyeOff, Gauge, History, ListChecks, Trash2, UserRoundCheck, Users, Hash, Eye } from 'lucide-react'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_THEAD, SortTh, useSort, THEME_ICON_CLASS } from './dashboardUi.js'
import { format } from 'date-fns'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { levelBarTone, scoreTone } from '../../lib/assessmentTone.js'
import { CardHelp } from '../ui/card-help.js'
import { Spinner } from '../ui/spinner.js'
import { SingleSelect } from '../ui/single-select.js'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { TeamSkillGapsCard } from './TeamSkillGaps.js'
import { OneToOnePrepDrawer } from './OneToOnePrepDrawer.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import type { AiAssessmentDashboardAssessment, AiAssessmentDashboardPerson } from '../../../shared/aiAssessments.js'
import { AI_ASSESSMENT_MAX_LEVEL } from '../../../shared/aiAssessments.js'

interface Props { teamId: string; weeksBack: number; productIds?: string[]; memberIds?: string[] }

// AI Assessment Scores (v1.463.0): the Leader dashboard over the scores AI
// Notes Generate and Run assessment wrote. One assessment at a time: the
// team's two averages (not-observed counted as zero, and observed only with
// the not-observed count beside it), a row per person, the average level per
// criterion and the scored activities. The viewer's own activities are never
// included, the same rule as the drawer's Assessments tab.

function keyOf(a: AiAssessmentDashboardAssessment): string {
  return a.assessmentId ?? `name:${a.name}`
}

function ScorePill({ score, title }: { score: number | null; title?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${scoreTone(score)}`} title={title}>
      <Gauge className="h-3 w-3 shrink-0" />
      {score === null ? '—' : score}
    </span>
  )
}

export function AiAssessmentScores({ teamId, weeksBack, productIds = [], memberIds = [] }: Props) {
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const [data, setData] = useState<AiAssessmentDashboardAssessment[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState('')
  const [prepFor, setPrepFor] = useState<AiAssessmentDashboardPerson | null>(null)

  const productKey = productIds.join(',')
  const memberKey = memberIds.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<AiAssessmentDashboardAssessment[]>(buildDashboardUrl('ai-assessments', { teamId, weeksBack, productIds, memberIds }))
      .then((res) => {
        if (stale) return
        setData(res.data ?? null)
        setError(res.error ? localizeError(res.error) : null)
      })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
    // productIds / memberIds are tracked by their joined keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, weeksBack, productKey, memberKey])

  const current = useMemo(() => {
    if (!data || data.length === 0) return null
    return data.find((a) => keyOf(a) === selected) ?? data[0]!
  }, [data, selected])

  const peopleSort = useSort(current?.people ?? [], {
    name: (p) => p.name,
    scored: (p) => p.scoredCount,
    zeroed: (p) => p.avgZeroed,
    observed: (p) => p.avgObserved,
    notObserved: (p) => p.avgNotObserved,
  })
  const criteriaSort = useSort(current?.criteria ?? [], {
    name: (c) => c.name,
    weight: (c) => c.weight,
    level: (c) => c.avgLevel,
    rate: (c) => (c.scoredCount === 0 ? 0 : c.observedCount / c.scoredCount),
  })
  const activitySort = useSort(current?.activities ?? [], {
    title: (a) => a.title,
    owner: (a) => a.ownerName,
    date: (a) => a.startDatetime,
    zeroed: (a) => a.zeroed,
    observed: (a) => a.observed,
    notObserved: (a) => a.notObservedCount,
  })

  const description = (
    <p className="text-sm text-gray-600 dark:text-gray-400">
      {t('leader.ai_assessments.description')}
    </p>
  )
  // It also counts coached demos, so it stands above the page's own empty state.
  const skillGaps = hasPermission(user, 'assessments.skill_gaps')
    && <TeamSkillGapsCard teamId={teamId} weeksBack={weeksBack} productIds={productIds} memberIds={memberIds} />

  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data || !current) {
    return (
      <div className="space-y-4">
        {description}
        {skillGaps}
        <p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.ai_assessments.empty')}</p>
      </div>
    )
  }

  const criteriaCount = current.criteria.length
  return (
    <div className="space-y-4">
      {description}

      {skillGaps}

      <div className="flex flex-wrap items-center gap-2">
        {data.length > 1 && (
          <SingleSelect
            label={t('leader.ai_assessments.select_assessment')}
            labelIcon={ClipboardCheck}
            options={data.map((a) => ({ value: keyOf(a), label: a.name, icon: ClipboardCheck, hint: String(a.scoredCount) }))}
            value={keyOf(current)}
            onChange={setSelected}
          />
        )}
        {data.length === 1 && (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-800 dark:text-gray-100">
            <ClipboardCheck className={`h-4 w-4 ${THEME_ICON_CLASS}`} />
            {current.name}
          </span>
        )}
        <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
          <EyeOff className="h-3 w-3" />
          {t('leader.ai_assessments.own_excluded')}
        </span>
      </div>

      {current.assessmentId === null && (
        <div className="flex items-center gap-2 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
          <Trash2 className="h-3.5 w-3.5 shrink-0" />
          {t('leader.ai_assessments.deleted')}
        </div>
      )}
      {current.olderVersionCount > 0 && (
        <div className="flex items-center gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
          <History className="h-3.5 w-3.5 shrink-0" />
          {t('leader.ai_assessments.older_versions', { count: current.olderVersionCount, total: current.scoredCount })}
        </div>
      )}

      <KpiGrid>
        <KpiCard label={t('leader.ai_assessments.kpi_scored')} value={current.scoredCount} sub={t('leader.ai_assessments.kpi_scored_hint', { count: current.people.length })} Icon={Hash} color="indigo" />
        <KpiCard label={t('leader.ai_assessments.kpi_zeroed')} value={current.avgZeroed === null ? '—' : current.avgZeroed} sub={t('leader.ai_assessments.kpi_zeroed_hint')} Icon={Gauge} color="violet" />
        <KpiCard label={t('leader.ai_assessments.kpi_observed')} value={current.avgObserved === null ? '—' : current.avgObserved} sub={t('leader.ai_assessments.kpi_observed_hint')} Icon={Eye} color="emerald" />
        <KpiCard label={t('leader.ai_assessments.kpi_not_observed')} value={current.avgNotObserved} sub={t('leader.ai_assessments.kpi_not_observed_hint', { count: criteriaCount })} Icon={EyeOff} color="amber" />
      </KpiGrid>

      <div className="grid gap-4 xl:grid-cols-2">
        <DashCard title={t('leader.ai_assessments.people_title')} icon={Users} sub={current.people.some((p) => p.canPrep) ? t('leader.one_to_one.open_hint') : undefined} actions={<CardHelp card="people" title={t('leader.ai_assessments.people_title')} />} bodyClassName={DASH_TABLE_WRAP}>
          <table className="w-full text-sm">
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh label={t('leader.ai_assessments.col_person')} colKey="name" sort={peopleSort} />
                <SortTh label={t('leader.ai_assessments.col_scored')} colKey="scored" sort={peopleSort} align="right" />
                <SortTh label={t('leader.ai_assessments.col_zeroed')} colKey="zeroed" sort={peopleSort} />
                <SortTh label={t('leader.ai_assessments.col_observed')} colKey="observed" sort={peopleSort} />
                <SortTh label={t('leader.ai_assessments.col_not_observed')} colKey="notObserved" sort={peopleSort} align="right" />
              </tr>
            </thead>
            <tbody>
              {peopleSort.sorted.map((p) => (
                <tr key={p.userId} className="border-t border-gray-100 first:border-t-0 dark:border-gray-800">
                  <td className="px-3 py-2 text-gray-800 dark:text-gray-100">
                    {p.canPrep ? (
                      <button type="button" onClick={() => setPrepFor(p)} title={t('leader.one_to_one.open')} className="inline-flex items-center gap-1.5 text-left font-medium text-blue-600 hover:underline dark:text-blue-400">
                        <UserRoundCheck className="h-3.5 w-3.5 shrink-0" />{p.name}
                      </button>
                    ) : p.name}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300">{p.scoredCount}</td>
                  <td className="px-3 py-2"><ScorePill score={p.avgZeroed} title={t('leader.ai_assessments.kpi_zeroed_hint')} /></td>
                  <td className="px-3 py-2"><ScorePill score={p.avgObserved} title={t('leader.ai_assessments.kpi_observed_hint')} /></td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300">{p.avgNotObserved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DashCard>

        <DashCard title={t('leader.ai_assessments.criteria_title')} icon={ListChecks} actions={<CardHelp card="criteria" title={t('leader.ai_assessments.criteria_title')} />} bodyClassName={DASH_TABLE_WRAP}>
          <table className="w-full text-sm">
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh label={t('leader.ai_assessments.col_criterion')} colKey="name" sort={criteriaSort} />
                <SortTh label={t('leader.ai_assessments.col_weight')} colKey="weight" sort={criteriaSort} align="right" />
                <SortTh label={t('leader.ai_assessments.col_avg_level')} colKey="level" sort={criteriaSort} />
                <SortTh label={t('leader.ai_assessments.col_observed_rate')} colKey="rate" sort={criteriaSort} align="right" />
              </tr>
            </thead>
            <tbody>
              {criteriaSort.sorted.map((c) => {
                const pct = c.avgLevel === null ? 0 : Math.round((c.avgLevel / AI_ASSESSMENT_MAX_LEVEL) * 100)
                const observedPct = c.scoredCount === 0 ? 0 : Math.round((c.observedCount / c.scoredCount) * 100)
                return (
                  <tr key={c.criterionId} className="border-t border-gray-100 dark:border-gray-900">
                    <td className="px-3 py-2 text-gray-800 dark:text-gray-100">{c.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300">{c.weight}</td>
                    <td className="px-3 py-2">
                      {c.avgLevel === null ? (
                        <span className="inline-flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                          <EyeOff className="h-3 w-3" />
                          {t('leader.ai_assessments.never_observed')}
                        </span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                            <div className={`h-full rounded-full ${levelBarTone(c.avgLevel)}`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-xs tabular-nums text-gray-600 dark:text-gray-300">{t('leader.ai_assessments.level_of', { level: c.avgLevel, max: AI_ASSESSMENT_MAX_LEVEL })}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300" title={t('leader.ai_assessments.observed_rate_hint', { observed: c.observedCount, total: c.scoredCount })}>
                      {observedPct}%
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </DashCard>
      </div>

      <DashCard
        title={t('leader.ai_assessments.activities_title')}
        icon={ClipboardCheck}
        actions={(
          <>
            {current.activities.length < current.scoredCount && (
              <span className="text-xs font-normal text-gray-500 dark:text-gray-400">
                {t('leader.ai_assessments.activities_more', { shown: current.activities.length, total: current.scoredCount })}
              </span>
            )}
            <CardHelp card="activities" title={t('leader.ai_assessments.activities_title')} />
          </>
        )}
        bodyClassName={DASH_TABLE_WRAP}
      >
        <table className="w-full text-sm">
          <thead className={DASH_THEAD}>
            <tr>
              <SortTh label={t('leader.ai_assessments.col_activity')} colKey="title" sort={activitySort} />
              <SortTh label={t('leader.ai_assessments.col_owner')} colKey="owner" sort={activitySort} />
              <SortTh label={t('leader.ai_assessments.col_date')} colKey="date" sort={activitySort} />
              <SortTh label={t('leader.ai_assessments.col_zeroed')} colKey="zeroed" sort={activitySort} />
              <SortTh label={t('leader.ai_assessments.col_observed')} colKey="observed" sort={activitySort} />
              <SortTh label={t('leader.ai_assessments.col_not_observed')} colKey="notObserved" sort={activitySort} align="right" />
            </tr>
          </thead>
          <tbody>
            {activitySort.sorted.map((a) => {
              const dayKey = format(new Date(a.startDatetime), 'yyyy-MM-dd')
              const older = current.currentVersion !== null && a.assessmentVersion < current.currentVersion
              return (
                <tr key={a.activityId} className="border-t border-gray-100 dark:border-gray-900">
                  <td className="px-3 py-2">
                    <a
                      href={`/activities?openActivityId=${a.activityId}&startDate=${dayKey}`}
                      className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      {a.title}
                      <ArrowUpRight className="h-3 w-3 shrink-0" />
                    </a>
                    {older && (
                      <span className="ml-2 inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400" title={t('leader.ai_assessments.older_version_hint')}>
                        <History className="h-3 w-3" />
                        {t('leader.ai_assessments.version', { version: a.assessmentVersion })}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{a.ownerName}</td>
                  <td className="px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{dayKey}</td>
                  <td className="px-3 py-2"><ScorePill score={a.zeroed} title={t('leader.ai_assessments.kpi_zeroed_hint')} /></td>
                  <td className="px-3 py-2"><ScorePill score={a.observed} title={t('leader.ai_assessments.kpi_observed_hint')} /></td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300">
                    {t('leader.ai_assessments.not_observed_of', { count: a.notObservedCount, total: a.criteriaCount })}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </DashCard>
      {prepFor && <OneToOnePrepDrawer teamId={teamId} person={prepFor} onClose={() => setPrepFor(null)} />}
    </div>
  )
}
