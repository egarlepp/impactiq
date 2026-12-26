import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarRange, EyeOff, Flag, Gauge, HeartHandshake, Info, Layers, Package, Star, Users, Presentation, ClipboardList, ThumbsUp, Timer, LayoutTemplate } from 'lucide-react'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_THEAD, SortTh, useSort } from './dashboardUi.js'
import { DashboardCardHelp } from './DashboardHelp.js'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import type { DemoDashboard, DemoDashboardAssessment, DemoDashboardDisposition, DemoDashboardSentiment } from '../../../shared/demoDashboard.js'

interface Props { teamId: string; weeksBack: number; productIds?: string[]; memberIds?: string[] }

// The Demos dashboard (docs/demos.md, phase 7, v1.525.0): the team's demos in
// the date range, by disposition, Technical Assessment and Sentiment (v1.582.0,
// by what each pick counts as), week, product and Subtype. The per-person table
// and the leaders' overall scores come back only for the teams the viewer
// leads, and never with the score on a demo of their own. It reads the demos
// already saved: no AI request.

const ROW = 'border-t border-gray-100 first:border-t-0 dark:border-gray-800'
const NAME = 'px-3 py-2 text-gray-800 dark:text-gray-100'
const NUM = 'px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300'
const TRACK = 'h-2 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800'

const DISPOSITION_BAR: Record<DemoDashboardDisposition, string> = {
  completed: 'bg-emerald-500 dark:bg-emerald-400',
  no_show: 'bg-rose-500 dark:bg-rose-400',
  cancelled: 'bg-gray-500 dark:bg-gray-400',
  none: 'bg-gray-300 dark:bg-gray-600',
}
const ASSESSMENT_BAR: Record<DemoDashboardAssessment, string> = {
  fit: 'bg-emerald-500 dark:bg-emerald-400',
  partial: 'bg-amber-500 dark:bg-amber-400',
  gap: 'bg-orange-500 dark:bg-orange-400',
  not_fit: 'bg-rose-500 dark:bg-rose-400',
  other: 'bg-gray-300 dark:bg-gray-600',
}
const SENTIMENT_BAR: Record<DemoDashboardSentiment, string> = {
  positive: 'bg-emerald-500 dark:bg-emerald-400',
  neutral: 'bg-sky-500 dark:bg-sky-400',
  negative: 'bg-amber-500 dark:bg-amber-400',
  blocked: 'bg-rose-500 dark:bg-rose-400',
  other: 'bg-gray-300 dark:bg-gray-600',
}

/** One bar per key, as a share of `whole`. */
function BarList<K extends string>({ rows, whole, bar, label }: { rows: { key: K; count: number }[]; whole: number; bar: Record<K, string>; label: (key: K) => string }) {
  const { t } = useTranslation()
  if (whole === 0) return <p className="text-sm text-gray-400 dark:text-gray-500">{t('leader.demos_dashboard.none_completed')}</p>
  return (
    <ul className="space-y-2">
      {rows.map((o) => (
        <li key={o.key} className="flex items-center gap-2 text-sm">
          <span className="w-32 shrink-0 truncate text-gray-700 dark:text-gray-200">{label(o.key)}</span>
          <div className={TRACK}><div className={`h-full rounded-full ${bar[o.key]}`} style={{ width: `${pct(o.count, whole)}%` }} /></div>
          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-gray-600 dark:text-gray-300">{o.count} · {pct(o.count, whole)}%</span>
        </li>
      ))}
    </ul>
  )
}

const pct = (part: number, whole: number): number => (whole === 0 ? 0 : Math.round((part / whole) * 100))

export function DemosDashboard({ teamId, weeksBack, productIds = [], memberIds = [] }: Props) {
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<DemoDashboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const productKey = productIds.join(',')
  const memberKey = memberIds.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<DemoDashboard>(buildDashboardUrl('demos', { teamId, weeksBack, productIds, memberIds }))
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

  const productSort = useSort(data?.products ?? [], { name: (p) => p.name, demos: (p) => p.demos, held: (p) => p.held, landed: (p) => p.strongFit })
  const subtypeSort = useSort(data?.subtypes ?? [], { name: (x) => x.name, demos: (x) => x.demos, held: (x) => x.held })
  const peopleSort = useSort(data?.people ?? [], {
    name: (p) => p.name,
    demos: (p) => p.demos,
    held: (p) => p.held,
    reviewed: (p) => p.reviewed,
    needsReview: (p) => p.needsReview,
    landed: (p) => p.strongFit,
    presented: (p) => p.presentedMinutes,
    score: (p) => p.avgLeaderScore,
  })

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.demos_dashboard.description')}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data || data.totals.demos === 0) {
    return <div className="space-y-4">{description}<p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.demos_dashboard.empty')}</p></div>
  }

  const { totals } = data
  const landed = data.assessments.find((o) => o.key === 'fit')?.count ?? 0
  const completed = data.dispositions.find((o) => o.key === 'completed')?.count ?? 0
  const duration = (minutes: number): string => (minutes < 60
    ? t('leader.demos_dashboard.minutes', { minutes })
    : t('leader.demos_dashboard.hours_minutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }))
  const maxWeek = Math.max(1, ...data.weeks.map((w) => w.demos))
  const weekLabel = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString(i18n.language, { month: 'short', day: 'numeric', timeZone: 'UTC' })

  return (
    <div className="space-y-4">
      {description}

      <KpiGrid>
        <KpiCard label={t('leader.demos_dashboard.kpi_demos')} value={totals.demos} sub={t('leader.demos_dashboard.kpi_demos_hint', { held: totals.held })} Icon={Presentation} color="indigo" />
        <KpiCard label={t('leader.demos_dashboard.kpi_needs_review')} value={totals.needsReview} sub={t('leader.demos_dashboard.kpi_needs_review_hint', { upcoming: totals.upcoming })} Icon={ClipboardList} color="amber" />
        <KpiCard label={t('leader.demos_dashboard.kpi_landed')} value={completed === 0 ? '—' : `${pct(landed, completed)}%`} sub={t('leader.demos_dashboard.kpi_landed_hint', { landed, reviewed: completed })} Icon={ThumbsUp} color="emerald" />
        <KpiCard
          label={t('leader.demos_dashboard.kpi_presented')}
          value={totals.avgPresentedMinutes === null ? '—' : duration(totals.avgPresentedMinutes)}
          sub={totals.avgPlannedMinutes === null ? undefined : t('leader.demos_dashboard.kpi_presented_hint', { planned: duration(totals.avgPlannedMinutes) })}
          Icon={Timer}
          color="sky"
        />
        <KpiCard label={t('leader.demos_dashboard.kpi_templates')} value={`${pct(totals.fromTemplate, totals.demos)}%`} sub={t('leader.demos_dashboard.kpi_templates_hint', { count: totals.fromTemplate, total: totals.demos })} Icon={LayoutTemplate} color="violet" />
      </KpiGrid>

      <div className="grid gap-4 xl:grid-cols-2">
        <DashCard title={t('leader.demos_dashboard.dispositions_title')} icon={Flag}>
          <BarList rows={data.dispositions} whole={totals.demos} bar={DISPOSITION_BAR} label={(k) => (k === 'none' ? t('leader.demos_dashboard.outcome_none') : t(`demos.review.disposition.${k}`))} />
        </DashCard>

        <DashCard title={t('leader.demos_dashboard.assessments_title')} icon={Gauge}>
          <BarList rows={data.assessments} whole={completed} bar={ASSESSMENT_BAR} label={(k) => (k === 'other' ? t('leader.demos_dashboard.category_other') : t(`demos.review_category.${k}`))} />
        </DashCard>

        <DashCard title={t('leader.demos_dashboard.sentiments_title')} icon={HeartHandshake}>
          <BarList rows={data.sentiments} whole={completed} bar={SENTIMENT_BAR} label={(k) => (k === 'other' ? t('leader.demos_dashboard.category_other') : t(`demos.review_category.${k}`))} />
        </DashCard>

        <DashCard title={t('leader.demos_dashboard.weeks_title')} icon={CalendarRange}>
          <ul className="space-y-2">
            {data.weeks.map((w) => (
              <li key={w.weekStart} className="flex items-center gap-2 text-sm" title={t('leader.demos_dashboard.week_hint', { held: w.held, demos: w.demos })}>
                <span className="w-16 shrink-0 text-xs tabular-nums text-gray-600 dark:text-gray-300">{weekLabel(w.weekStart)}</span>
                <div className={TRACK}>
                  <div className="relative h-full rounded-full bg-violet-200 dark:bg-violet-900" style={{ width: `${pct(w.demos, maxWeek)}%` }}>
                    <div className="h-full rounded-full bg-violet-600 dark:bg-violet-400" style={{ width: `${pct(w.held, w.demos)}%` }} />
                  </div>
                </div>
                <span className="w-24 shrink-0 text-right text-xs tabular-nums text-gray-600 dark:text-gray-300">{t('leader.demos_dashboard.week_hint', { held: w.held, demos: w.demos })}</span>
              </li>
            ))}
          </ul>
        </DashCard>

        <DashCard title={t('leader.demos_dashboard.products_title')} icon={Package}>
          {data.products.length === 0 ? <p className="text-sm text-gray-400 dark:text-gray-500">{t('leader.demos_dashboard.products_empty')}</p> : (
            <div className={DASH_TABLE_WRAP}>
            <table className="w-full text-sm">
              <thead className={DASH_THEAD}>
                <tr>
                  <SortTh label={t('leader.demos_dashboard.col_product')} colKey="name" sort={productSort} />
                  <SortTh label={t('leader.demos_dashboard.col_demos')} colKey="demos" sort={productSort} align="right" />
                  <SortTh label={t('leader.demos_dashboard.col_held')} colKey="held" sort={productSort} align="right" />
                  <SortTh label={t('leader.demos_dashboard.col_landed')} colKey="landed" sort={productSort} align="right" />
                </tr>
              </thead>
              <tbody>
                {productSort.sorted.map((p) => (
                  <tr key={p.id} className={ROW}>
                    <td className={NAME}>{p.name}</td>
                    <td className={NUM}>{p.demos}</td>
                    <td className={NUM}>{p.held}</td>
                    <td className={NUM}>{p.strongFit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </DashCard>

        <DashCard title={t('leader.demos_dashboard.subtypes_title')} icon={Layers} bodyClassName={DASH_TABLE_WRAP}>
          <table className="w-full text-sm">
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh label={t('leader.demos_dashboard.col_subtype')} colKey="name" sort={subtypeSort} />
                <SortTh label={t('leader.demos_dashboard.col_demos')} colKey="demos" sort={subtypeSort} align="right" />
                <SortTh label={t('leader.demos_dashboard.col_held')} colKey="held" sort={subtypeSort} align="right" />
              </tr>
            </thead>
            <tbody>
              {subtypeSort.sorted.map((s) => (
                <tr key={s.name ?? ''} className={ROW}>
                  <td className={s.name === null ? 'px-3 py-2 text-gray-400 dark:text-gray-500' : NAME}>{s.name ?? t('leader.demos_dashboard.subtype_none')}</td>
                  <td className={NUM}>{s.demos}</td>
                  <td className={NUM}>{s.held}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DashCard>
      </div>

      {data.people === null ? (
        <p className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400"><Info className="h-3.5 w-3.5 shrink-0" />{t('leader.demos_dashboard.people_hidden')}</p>
      ) : (
        <DashCard
          title={t('leader.demos_dashboard.people_title')}
          icon={Users}
          actions={<><span className="inline-flex items-center gap-1 text-xs font-normal text-gray-500 dark:text-gray-400"><EyeOff className="h-3 w-3" />{t('leader.demos_dashboard.people_note')}</span><DashboardCardHelp card="demo_people" title={t('leader.demos_dashboard.people_title')} /></>}
          bodyClassName={DASH_TABLE_WRAP}
        >
          <table className="w-full text-sm">
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh label={t('leader.demos_dashboard.col_person')} colKey="name" sort={peopleSort} />
                <SortTh label={t('leader.demos_dashboard.col_demos')} colKey="demos" sort={peopleSort} align="right" />
                <SortTh label={t('leader.demos_dashboard.col_held')} colKey="held" sort={peopleSort} align="right" />
                <SortTh label={t('leader.demos_dashboard.col_reviewed')} colKey="reviewed" sort={peopleSort} align="right" />
                <SortTh label={t('leader.demos_dashboard.col_needs_review')} colKey="needsReview" sort={peopleSort} align="right" />
                <SortTh label={t('leader.demos_dashboard.col_landed')} colKey="landed" sort={peopleSort} align="right" />
                <SortTh label={t('leader.demos_dashboard.col_presented')} colKey="presented" sort={peopleSort} align="right" />
                <SortTh label={t('leader.demos_dashboard.col_score')} colKey="score" sort={peopleSort} align="right" />
              </tr>
            </thead>
            <tbody>
              {peopleSort.sorted.map((p) => (
                <tr key={p.userId} className={ROW}>
                  <td className={NAME}>{p.name}</td>
                  <td className={NUM}>{p.demos}</td>
                  <td className={NUM}>{p.held}</td>
                  <td className={NUM}>{p.reviewed}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${p.needsReview > 0 ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-gray-600 dark:text-gray-300'}`}>{p.needsReview}</td>
                  <td className={NUM}>{p.strongFit}</td>
                  <td className={NUM}>{p.presentedMinutes === 0 ? '—' : duration(p.presentedMinutes)}</td>
                  <td className={NUM} title={t('leader.demos_dashboard.score_hint', { count: p.scored })}>
                    {p.avgLeaderScore === null ? '—' : (
                      <span className="inline-flex items-center gap-1"><Star className="h-3 w-3 text-amber-500 dark:text-amber-400" />{p.avgLeaderScore}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DashCard>
      )}
    </div>
  )
}
