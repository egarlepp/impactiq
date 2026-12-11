import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CalendarClock, CircleSlash, Hourglass, Info, Layers, ListTodo, MoonStar, Timer, TrendingUp, type LucideIcon } from 'lucide-react'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { useDisplayCurrency } from '../../lib/displayCurrency.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { sharePct } from '../../../shared/productFit.js'
import { COVERAGE_CLOSING_DAYS, type CoverageFirstTouch, type CoverageGapStatus, type CoverageGaps as Data } from '../../../shared/coverageGaps.js'

interface Props { teamId: string; memberIds?: string[]; stages?: string[]; forecast?: string[]; acv?: string[] }

// Pipeline Coverage Gaps (v1.601.0, src/shared/coverageGaps.ts): open deals
// with no SE activity, deals that went quiet and the wait for a first
// activity. No date range: a gap is open now or it is not. Deals and their
// reps are named; no ImpactIQ user is. It reads saved data: no AI, CRM or
// calendar request.

const NUM = 'whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300'
const TEXT = 'whitespace-nowrap px-3 py-2 text-gray-600 dark:text-gray-300'
const PILL = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'
const WARN = 'font-medium text-rose-700 dark:text-rose-300'
const STATUS: Record<CoverageGapStatus, { Icon: LucideIcon; cls: string }> = {
  uncovered: { Icon: CircleSlash, cls: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200' },
  quiet:     { Icon: MoonStar,    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
}
const BUCKETS: { key: Exclude<keyof CoverageFirstTouch, 'medianDays'>; bar: string }[] = [
  { key: 'week',    bar: 'bg-emerald-500 dark:bg-emerald-400' },
  { key: 'month',   bar: 'bg-sky-500 dark:bg-sky-400' },
  { key: 'quarter', bar: 'bg-amber-500 dark:bg-amber-400' },
  { key: 'later',   bar: 'bg-orange-500 dark:bg-orange-400' },
  { key: 'never',   bar: 'bg-rose-500 dark:bg-rose-400' },
]

export function CoverageGaps({ teamId, memberIds = [], stages: stageFilter = [], forecast = [], acv = [] }: Props) {
  const { t } = useTranslation()
  const { fmt } = useDisplayCurrency()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const memberKey = memberIds.join(',')
  const stageKey = stageFilter.join(',')
  const forecastKey = forecast.join(',')
  const acvKey = acv.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<Data>(buildDashboardUrl('coverage-gaps', {
      teamId, memberIds,
      extra: { stages: stageKey || undefined, forecast: forecastKey || undefined, acv: acvKey || undefined },
    }))
      .then((res) => {
        if (stale) return
        setData(res.data ?? null)
        setError(res.error ? localizeError(res.error) : null)
      })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
    // The filter arrays are tracked by their joined keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, memberKey, stageKey, forecastKey, acvKey])

  const deals = useSort(data?.rows ?? [], {
    status: (r) => r.status, name: (r) => r.name, owner: (r) => r.owner, stage: (r) => r.stage,
    close: (r) => r.closeDate, acv: (r) => r.acv, last: (r) => r.daysSinceTouch, age: (r) => r.ageDays,
  }, { key: 'acv', dir: 'desc' })
  const stages = useSort(data?.stages ?? [], {
    stage: (s) => s.stage, deals: (s) => s.deals, acv: (s) => s.acv, uncovered: (s) => s.uncoveredAcv,
    share: (s) => sharePct(s.uncoveredAcv, s.acv), quiet: (s) => s.quiet,
  }, { key: 'uncovered', dir: 'desc' })

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.coverage_gaps.description')}</p>
  const scopeNote = data?.scope === 'all' && (
    <p className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {t('leader.coverage_gaps.scope_all')}
    </p>
  )
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data || data.open.deals === 0) {
    return <div className="space-y-4">{description}{scopeNote}<p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.coverage_gaps.empty')}</p></div>
  }

  const { open, uncovered, quiet, closingSoon, firstTouch } = data
  const gapDeals = uncovered.deals + quiet.deals
  const touched = open.deals - firstTouch.never
  const coveredPct = sharePct(open.deals - gapDeals, open.deals) ?? 0
  const pct = (part: number, all: number): string => { const p = sharePct(part, all); return p === null ? '—' : `${p}%` }

  return (
    <div className="space-y-4">
      {description}
      {scopeNote}

      <KpiGrid>
        <KpiCard label={t('leader.coverage_gaps.kpi_uncovered')} value={fmt(uncovered.acv)} sub={t('leader.coverage_gaps.kpi_uncovered_hint', { count: uncovered.deals })} Icon={CircleSlash} color="rose" />
        <KpiCard label={t('leader.coverage_gaps.kpi_closing')} value={fmt(closingSoon.acv)} sub={t('leader.coverage_gaps.kpi_closing_hint', { count: closingSoon.deals })} Icon={CalendarClock} color="amber" />
        <KpiCard label={t('leader.coverage_gaps.kpi_quiet')} value={quiet.deals} sub={t('leader.coverage_gaps.kpi_quiet_hint', { amount: fmt(quiet.acv) })} Icon={MoonStar} color="violet" />
        <KpiCard
          label={t('leader.coverage_gaps.kpi_first')}
          value={firstTouch.medianDays === null ? '—' : t('leader.coverage_gaps.days', { count: firstTouch.medianDays })}
          sub={firstTouch.medianDays === null ? t('leader.coverage_gaps.kpi_first_none') : t('leader.coverage_gaps.kpi_first_hint', { touched, open: open.deals })}
          Icon={Timer}
          color="teal"
        />
        <KpiCard label={t('leader.coverage_gaps.kpi_open')} value={fmt(open.acv)} sub={t('leader.coverage_gaps.kpi_open_hint', { count: open.deals, pct: coveredPct })} Icon={TrendingUp} color="sky" />
      </KpiGrid>

      <DashCard
        title={t('leader.coverage_gaps.table_title')}
        sub={[
          t('leader.coverage_gaps.table_sub', { count: data.rows.length }),
          ...(data.more > 0 ? [t('leader.coverage_gaps.table_more', { count: data.more })] : []),
        ].join(' ')}
        icon={ListTodo}
      >
        {data.rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.coverage_gaps.empty_gaps')}</p>
        ) : (
          <div className={DASH_TABLE_WRAP}>
            <table className={DASH_TABLE}>
              <thead className={DASH_THEAD}>
                <tr>
                  <SortTh colKey="status" sort={deals} label={t('leader.coverage_gaps.col_status')} className="whitespace-nowrap" />
                  <SortTh colKey="name" sort={deals} label={t('leader.coverage_gaps.col_deal')} className="whitespace-nowrap" />
                  <SortTh colKey="owner" sort={deals} label={t('leader.coverage_gaps.col_rep')} className="whitespace-nowrap" />
                  <SortTh colKey="stage" sort={deals} label={t('leader.coverage_gaps.col_stage')} className="whitespace-nowrap" />
                  <SortTh colKey="close" sort={deals} label={t('leader.coverage_gaps.col_close')} className="whitespace-nowrap" />
                  <SortTh colKey="acv" sort={deals} label={t('leader.coverage_gaps.col_acv')} className="whitespace-nowrap" align="right" />
                  <SortTh colKey="last" sort={deals} label={t('leader.coverage_gaps.col_last')} className="whitespace-nowrap" />
                  <SortTh colKey="age" sort={deals} label={t('leader.coverage_gaps.col_age')} className="whitespace-nowrap" align="right" />
                </tr>
              </thead>
              <tbody>
                {deals.sorted.map((r, i) => {
                  const s = STATUS[r.status]
                  const closing = r.daysToClose !== null && r.daysToClose <= COVERAGE_CLOSING_DAYS
                  return (
                    <tr key={`${r.name}-${r.closeDate ?? ''}-${i}`} className={DASH_TR}>
                      <td className="px-3 py-2">
                        <span className={`${PILL} ${s.cls}`}><s.Icon className="h-3 w-3 shrink-0" />{t(`leader.coverage_gaps.status_${r.status}`)}</span>
                      </td>
                      <td className="px-3 py-2 font-medium text-gray-800 dark:text-gray-100">{r.name || '—'}</td>
                      <td className={TEXT}>{r.owner ?? '—'}</td>
                      <td className={TEXT}>{r.stage ?? '—'}</td>
                      <td className={`whitespace-nowrap px-3 py-2 tabular-nums ${closing ? WARN : 'text-gray-600 dark:text-gray-300'}`}>
                        {r.closeDate ?? '—'}
                        {r.daysToClose !== null && r.daysToClose < 0 && (
                          <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs"><Hourglass className="h-3 w-3 shrink-0" />{t('leader.coverage_gaps.close_past')}</span>
                        )}
                      </td>
                      <td className={NUM}>{fmt(r.acv)}</td>
                      <td className={TEXT}>{r.daysSinceTouch === null ? t('leader.coverage_gaps.last_never') : t('leader.coverage_gaps.days_ago', { count: r.daysSinceTouch })}</td>
                      <td className={NUM}>{r.ageDays === null ? '—' : t('leader.coverage_gaps.days', { count: r.ageDays })}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </DashCard>

      <div className="grid gap-4 2xl:grid-cols-5">
        <div className="min-w-0 2xl:col-span-3">
        <DashCard title={t('leader.coverage_gaps.stage_title')} sub={t('leader.coverage_gaps.stage_sub')} icon={Layers}>
          <div className={DASH_TABLE_WRAP}>
            <table className={DASH_TABLE}>
              <thead className={DASH_THEAD}>
                <tr>
                  <SortTh colKey="stage" sort={stages} label={t('leader.coverage_gaps.col_stage')} className="whitespace-nowrap" />
                  <SortTh colKey="deals" sort={stages} label={t('leader.coverage_gaps.col_deals')} className="whitespace-nowrap" align="right" />
                  <SortTh colKey="acv" sort={stages} label={t('leader.coverage_gaps.col_pipeline')} className="whitespace-nowrap" align="right" />
                  <SortTh colKey="uncovered" sort={stages} label={t('leader.coverage_gaps.col_uncovered')} className="whitespace-nowrap" align="right" />
                  <SortTh colKey="share" sort={stages} label={t('leader.coverage_gaps.col_share')} className="whitespace-nowrap" align="right" />
                  <SortTh colKey="quiet" sort={stages} label={t('leader.coverage_gaps.col_quiet')} className="whitespace-nowrap" align="right" />
                </tr>
              </thead>
              <tbody>
                {stages.sorted.map((s) => {
                  const share = sharePct(s.uncoveredAcv, s.acv)
                  return (
                    <tr key={s.stage ?? ''} className={DASH_TR}>
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-800 dark:text-gray-100">{s.stage ?? t('leader.coverage_gaps.stage_none')}</td>
                      <td className={NUM}>{s.deals}</td>
                      <td className={NUM}>{fmt(s.acv)}</td>
                      <td className={NUM}>{fmt(s.uncoveredAcv)}<span className="ml-1 text-xs text-gray-400 dark:text-gray-500">{s.uncovered}</span></td>
                      <td className={`${NUM} ${share !== null && share >= 50 ? WARN : ''}`}>{pct(s.uncoveredAcv, s.acv)}</td>
                      <td className={NUM}>{s.quiet}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </DashCard>
        </div>

        <div className="min-w-0 2xl:col-span-2">
        <DashCard title={t('leader.coverage_gaps.first_title')} sub={t('leader.coverage_gaps.first_sub')} icon={Timer}>
          <ul className="space-y-2.5">
            {BUCKETS.map(({ key, bar }) => {
              const n = firstTouch[key]
              const share = sharePct(n, open.deals) ?? 0
              return (
                <li key={key} className="grid grid-cols-[9rem_1fr_5rem] items-center gap-3 text-sm">
                  <span className="text-gray-700 dark:text-gray-200">{t(`leader.coverage_gaps.bucket_${key}`)}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                    <span className={`block h-full rounded-full ${bar}`} style={{ width: `${share}%` }} />
                  </span>
                  <span className="text-right tabular-nums text-gray-600 dark:text-gray-300">{n}<span className="ml-1 text-xs text-gray-400 dark:text-gray-500">{share}%</span></span>
                </li>
              )
            })}
          </ul>
        </DashCard>
        </div>
      </div>

      <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          {t('leader.coverage_gaps.note')}
          {data.asOf && <> {t('leader.attach_rate.snapshot_as_of', { when: new Date(data.asOf).toLocaleString() })}.</>}
        </span>
      </p>
    </div>
  )
}
