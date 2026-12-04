import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUp, ArrowDown, Minus, Clock, History, TrendingUp, Shuffle, Layers } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Spinner } from '../ui/spinner.js'
import { TrendChip } from '../ui/trend-chip.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import type { CompareMode } from '../../lib/period.js'
import { weekShiftFor, buildDashboardUrl } from '../../lib/dashboard-fetch.js'

interface PerType { activityTypeName: string; current: number; prior: number; delta: number }
interface Resp { currentTotal: number; priorTotal: number; delta: number; pctDelta: number | null; perType: PerType[] }

function trendIcon(delta: number) {
  if (Math.abs(delta) < 0.5) return Minus
  return delta > 0 ? ArrowUp : ArrowDown
}
function trendColor(delta: number) {
  if (Math.abs(delta) < 0.5) return 'text-gray-500 dark:text-gray-400'
  return delta > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
}

interface Props { teamId: string; weeksBack: number; productIds?: string[]; userId?: string | null; memberIds?: string[]; compareMode?: CompareMode }

export function WowDelta({ teamId, weeksBack, productIds = [], userId, memberIds, compareMode = 'off' }: Props) {
  const { t } = useTranslation()
  const [data, setData] = useState<Resp | null>(null)
  const [loading, setLoading] = useState(true)
  const [priorPeriodTotal, setPriorPeriodTotal] = useState<number | null>(null)
  const sort = useSort<PerType>(data?.perType ?? [], {
    type: (r) => r.activityTypeName,
    current: (r) => r.current,
    prior: (r) => r.prior,
    delta: (r) => r.delta,
  })

  useEffect(() => {
    void (async () => {
      setLoading(true)
      setData(null)
      const res = await api.get<Resp>(buildDashboardUrl('wow-delta', { teamId, weeksBack, productIds, userId, memberIds }))
      setData(res.data ?? null)
      setLoading(false)
    })()
  }, [teamId, weeksBack, productIds.join(','), userId, memberIds?.join(',')])

  useEffect(() => {
    if (compareMode === 'off') { setPriorPeriodTotal(null); return }
    api.get<Resp>(buildDashboardUrl('wow-delta', { teamId, weeksBack, productIds, userId, memberIds, weekShift: weekShiftFor(compareMode) }))
      .then((res) => setPriorPeriodTotal(res.data?.currentTotal ?? null))
  }, [teamId, weeksBack, productIds.join(','), userId, memberIds?.join(','), compareMode])

  if (loading) return <div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div>
  if (!data) return <DashboardEmptyState />

  const TotalIcon = trendIcon(data.delta)
  const mover = data.perType.length > 0
    ? data.perType.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a), data.perType[0]!)
    : null

  return (
    <div className="flex flex-col gap-4">
      <KpiGrid className="xl:grid-cols-4">
        <KpiCard label={t('leader.kpi.current_hours')} value={`${data.currentTotal.toFixed(1)}h`} sub={t('leader.wow.headline', { weeks: weeksBack })} Icon={Clock} color="indigo">
          {compareMode !== 'off' && priorPeriodTotal !== null && <TrendChip current={data.currentTotal} prior={priorPeriodTotal} mode={compareMode} />}
        </KpiCard>
        <KpiCard label={t('leader.kpi.prior_hours')} value={`${data.priorTotal.toFixed(1)}h`} Icon={History} color="gray" />
        <KpiCard
          label={t('leader.kpi.change')}
          value={<span className="inline-flex items-center gap-1"><TotalIcon className="h-4 w-4" />{data.delta > 0 ? '+' : ''}{data.delta.toFixed(1)}h</span>}
          sub={data.pctDelta != null ? `${data.pctDelta > 0 ? '+' : ''}${data.pctDelta.toFixed(0)}%` : undefined}
          Icon={TrendingUp}
          color={Math.abs(data.delta) < 0.5 ? 'sky' : data.delta > 0 ? 'emerald' : 'rose'}
        />
        <KpiCard label={t('leader.kpi.biggest_mover')} value={mover ? `${mover.delta > 0 ? '+' : ''}${mover.delta.toFixed(1)}h` : '—'} sub={mover?.activityTypeName} Icon={Shuffle} color="amber" />
      </KpiGrid>

      {data.perType.length > 0 && (
        <DashCard title={t('leader.wow.by_type')} icon={Layers}>
          <div className={DASH_TABLE_WRAP}>
          <table className={DASH_TABLE}>
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh label={t('leader.wow.type')} colKey="type" sort={sort} />
                <SortTh label={t('leader.wow.current')} colKey="current" sort={sort} align="right" />
                <SortTh label={t('leader.wow.prior')} colKey="prior" sort={sort} align="right" />
                <SortTh label={t('leader.wow.delta')} colKey="delta" sort={sort} align="right" />
              </tr>
            </thead>
            <tbody>
              {sort.sorted.map((r) => {
                const Icon = trendIcon(r.delta)
                return (
                  <tr key={r.activityTypeName} className={DASH_TR}>
                    <td className="px-3 py-1.5 text-gray-700 dark:text-gray-300">{r.activityTypeName}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-gray-700 dark:text-gray-300">{r.current.toFixed(1)}h</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-gray-500 dark:text-gray-400">{r.prior.toFixed(1)}h</td>
                    <td className={`px-3 py-1.5 text-right font-medium tabular-nums ${trendColor(r.delta)}`}>
                      <span className="inline-flex items-center gap-1"><Icon className="h-3 w-3" />{r.delta > 0 ? '+' : ''}{r.delta.toFixed(1)}h</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </DashCard>
      )}
    </div>
  )
}
