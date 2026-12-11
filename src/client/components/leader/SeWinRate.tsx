import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CalendarRange, Info, Scale, Timer, Trophy, UserCheck, UserX, Users, XCircle, type LucideIcon } from 'lucide-react'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { useDisplayCurrency } from '../../lib/displayCurrency.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { sharePct } from '../../../shared/productFit.js'
import { WIN_RATE_MIN_DEALS, winRatePct, type SeWinRate as Data, type WinRateGroup } from '../../../shared/seWinRate.js'

interface Props { teamId: string; weeksBack: number; memberIds?: string[]; stages?: string[]; forecast?: string[]; acv?: string[] }

// SE Engagement and Win Rate (v1.602.0, src/shared/seWinRate.ts): deals that
// closed in the range, split by whether the team logged activity on them
// before they closed. The note about why the two rates differ is part of the
// page, not a footnote. Team level only: no deal, rep or person is named. It
// reads saved data: no AI, CRM or calendar request.

const NUM = 'whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300'
const NAME = 'whitespace-nowrap px-3 py-2 font-medium text-gray-800 dark:text-gray-100'
const SUBTLE = 'ml-1 text-xs text-gray-400 dark:text-gray-500'

interface GroupRow { key: string; label: string; Icon?: LucideIcon; tone?: string; group: WinRateGroup }

// One row per group of closed deals, in the order given until a header is clicked.
function GroupTable({ firstCol, rows }: { firstCol: string; rows: GroupRow[] }) {
  const { t } = useTranslation()
  const { fmt } = useDisplayCurrency()
  const sort = useSort(rows.map((r, order) => ({ ...r, order })), {
    order: (r) => r.order, closed: (r) => r.group.deals, rate: (r) => winRatePct(r.group),
    won: (r) => r.group.wonAcv, lost: (r) => r.group.lostAcv, hoursWon: (r) => r.group.wonHours, hoursLost: (r) => r.group.lostHours,
  })
  const hours = (n: number): string => t('leader.product_fit.hours', { n: n.toLocaleString(undefined, { maximumFractionDigits: 1 }) })
  return (
    <div className={DASH_TABLE_WRAP}>
      <table className={DASH_TABLE}>
        <thead className={DASH_THEAD}>
          <tr>
            <SortTh colKey="order" sort={sort} label={firstCol} className="whitespace-nowrap" />
            <SortTh colKey="closed" sort={sort} label={t('leader.se_win_rate.col_closed')} className="whitespace-nowrap" align="right" />
            <SortTh colKey="rate" sort={sort} label={t('leader.se_win_rate.col_rate')} className="whitespace-nowrap" align="right" />
            <SortTh colKey="won" sort={sort} label={t('leader.product_fit.col_won')} className="whitespace-nowrap" align="right" />
            <SortTh colKey="lost" sort={sort} label={t('leader.product_fit.col_lost')} className="whitespace-nowrap" align="right" />
            <SortTh colKey="hoursWon" sort={sort} label={t('leader.se_win_rate.col_hours_won')} className="whitespace-nowrap" align="right" />
            <SortTh colKey="hoursLost" sort={sort} label={t('leader.se_win_rate.col_hours_lost')} className="whitespace-nowrap" align="right" />
          </tr>
        </thead>
        <tbody>
          {sort.sorted.map(({ key, label, Icon, tone, group: g }) => {
            const pct = winRatePct(g)
            return (
              <tr key={key} className={DASH_TR}>
                <td className={NAME}>
                  <span className="inline-flex items-center gap-1.5">{Icon && <Icon className={`h-3.5 w-3.5 shrink-0 ${tone ?? ''}`} />}{label}</span>
                </td>
                <td className={NUM}>{g.deals}</td>
                <td className={`${NUM} font-medium text-gray-800 dark:text-gray-100`}>{pct === null ? '—' : `${pct}%`}</td>
                <td className={NUM}>{fmt(g.wonAcv)}<span className={SUBTLE}>{g.won}</span></td>
                <td className={NUM}>{fmt(g.lostAcv)}<span className={SUBTLE}>{g.lost}</span></td>
                <td className={NUM}>{g.wonHours > 0 ? hours(g.wonHours) : '—'}</td>
                <td className={NUM}>{g.lostHours > 0 ? hours(g.lostHours) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function SeWinRate({ teamId, weeksBack, memberIds = [], stages = [], forecast = [], acv = [] }: Props) {
  const { t } = useTranslation()
  const { fmt } = useDisplayCurrency()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const memberKey = memberIds.join(',')
  const stageKey = stages.join(',')
  const forecastKey = forecast.join(',')
  const acvKey = acv.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<Data>(buildDashboardUrl('se-win-rate', {
      teamId, weeksBack, memberIds,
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
  }, [teamId, weeksBack, memberKey, stageKey, forecastKey, acvKey])

  const periods = useSort((data?.periods ?? []).map((p, order) => ({ ...p, order })), {
    order: (p) => p.order, closed: (p) => p.withSe.deals + p.withoutSe.deals,
    rateWith: (p) => winRatePct(p.withSe), rateWithout: (p) => winRatePct(p.withoutSe),
    won: (p) => p.withSe.wonAcv, lost: (p) => p.withSe.lostAcv,
  })

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.se_win_rate.description')}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  const closed = data ? data.withSe.deals + data.withoutSe.deals : 0
  if (!data || closed === 0) {
    return <div className="space-y-4">{description}<p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.se_win_rate.empty')}</p></div>
  }

  const { withSe, withoutSe } = data
  const rate = (g: WinRateGroup): string => { const p = winRatePct(g); return p === null ? '—' : `${p}%` }
  // A card shows a rate only once the group is large enough to mean something.
  const cardRate = (g: WinRateGroup): string => (g.deals < WIN_RATE_MIN_DEALS ? '—' : rate(g))
  const cardHint = (g: WinRateGroup): string => (
    g.deals < WIN_RATE_MIN_DEALS
      ? t('leader.se_win_rate.kpi_too_few', { count: g.deals, min: WIN_RATE_MIN_DEALS })
      : t('leader.se_win_rate.kpi_rate_hint', { won: g.won, count: g.deals }))
  const hours = (n: number): string => t('leader.product_fit.hours', { n: n.toLocaleString(undefined, { maximumFractionDigits: 1 }) })
  const money = (amount: number, count: number) => <>{fmt(amount)}<span className={SUBTLE}>{count}</span></>
  return (
    <div className="space-y-4">
      {description}

      <p className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t('leader.se_win_rate.caveat')}
      </p>
      {data.scope === 'all' && (
        <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t('leader.se_win_rate.scope_all')}
        </p>
      )}

      <KpiGrid>
        <KpiCard label={t('leader.se_win_rate.kpi_with')} value={cardRate(withSe)} sub={cardHint(withSe)} Icon={UserCheck} color="emerald" />
        <KpiCard label={t('leader.se_win_rate.kpi_without')} value={cardRate(withoutSe)} sub={cardHint(withoutSe)} Icon={UserX} color="amber" />
        <KpiCard label={t('leader.se_win_rate.kpi_won')} value={fmt(withSe.wonAcv)} sub={t('leader.demo_outcomes.kpi_won_hint', { count: withSe.won })} Icon={Trophy} color="sky" />
        <KpiCard label={t('leader.se_win_rate.kpi_lost')} value={fmt(withSe.lostAcv)} sub={t('leader.se_win_rate.kpi_lost_hint', { count: withSe.lost, hours: hours(withSe.lostHours) })} Icon={XCircle} color="rose" />
        <KpiCard label={t('leader.se_win_rate.kpi_share')} value={`${sharePct(withSe.deals, closed) ?? 0}%`} sub={t('leader.se_win_rate.kpi_share_hint', { with: withSe.deals, count: closed })} Icon={Users} color="violet" />
      </KpiGrid>

      <DashCard title={t('leader.se_win_rate.split_title')} sub={t('leader.se_win_rate.split_sub')} icon={Scale}>
        <GroupTable
          firstCol={t('leader.se_win_rate.col_group')}
          rows={[
            { key: 'with', label: t('leader.se_win_rate.row_with'), Icon: UserCheck, tone: 'text-emerald-600 dark:text-emerald-400', group: withSe },
            { key: 'without', label: t('leader.se_win_rate.row_without'), Icon: UserX, tone: 'text-amber-600 dark:text-amber-400', group: withoutSe },
          ]}
        />
      </DashCard>

      <DashCard title={t('leader.se_win_rate.hours_title')} sub={t('leader.se_win_rate.hours_sub')} icon={Timer}>
        <GroupTable
          firstCol={t('leader.se_win_rate.col_hours')}
          rows={data.buckets.map((b) => ({ key: b.key, label: t(`leader.se_win_rate.bucket_${b.key}`), group: b.group }))}
        />
      </DashCard>

      <DashCard title={t('leader.se_win_rate.period_title')} sub={t('leader.se_win_rate.period_sub')} icon={CalendarRange}>
        <div className={DASH_TABLE_WRAP}>
          <table className={DASH_TABLE}>
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh colKey="order" sort={periods} label={t('leader.se_win_rate.col_quarter')} className="whitespace-nowrap" />
                <SortTh colKey="closed" sort={periods} label={t('leader.se_win_rate.col_closed')} className="whitespace-nowrap" align="right" />
                <SortTh colKey="rateWith" sort={periods} label={t('leader.se_win_rate.kpi_with')} className="whitespace-nowrap" align="right" />
                <SortTh colKey="rateWithout" sort={periods} label={t('leader.se_win_rate.kpi_without')} className="whitespace-nowrap" align="right" />
                <SortTh colKey="won" sort={periods} label={t('leader.se_win_rate.kpi_won')} className="whitespace-nowrap" align="right" />
                <SortTh colKey="lost" sort={periods} label={t('leader.se_win_rate.kpi_lost')} className="whitespace-nowrap" align="right" />
              </tr>
            </thead>
            <tbody>
              {periods.sorted.map((p) => (
                <tr key={p.label} className={DASH_TR}>
                  <td className={NAME}>{p.label}</td>
                  <td className={NUM}>{p.withSe.deals + p.withoutSe.deals}</td>
                  <td className={NUM}>{rate(p.withSe)}<span className={SUBTLE}>{p.withSe.deals}</span></td>
                  <td className={NUM}>{rate(p.withoutSe)}<span className={SUBTLE}>{p.withoutSe.deals}</span></td>
                  <td className={NUM}>{money(p.withSe.wonAcv, p.withSe.won)}</td>
                  <td className={NUM}>{money(p.withSe.lostAcv, p.withSe.lost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DashCard>

      <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t('leader.se_win_rate.note')}
      </p>
    </div>
  )
}
