import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Clock, Info, Package, TrendingUp, Trophy, XCircle } from 'lucide-react'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { useDisplayCurrency } from '../../lib/displayCurrency.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { sharePct, type ProductFit as Data } from '../../../shared/productFit.js'

interface Props { teamId: string; weeksBack: number; productIds?: string[]; memberIds?: string[] }

// Product Fit and Revenue (v1.600.0, src/shared/productFit.ts): per product,
// SE hours, how its demos were assessed and the deals it was part of. A deal
// or demo with several products counts under each. Team level only: nobody is
// named. It reads saved data: no AI, CRM or calendar request.

const NUM = 'whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300'
const NAME = 'whitespace-nowrap px-3 py-2 font-medium text-gray-800 dark:text-gray-100'
const SUBTLE = 'ml-1 text-xs text-gray-400 dark:text-gray-500'

export function ProductFit({ teamId, weeksBack, productIds = [], memberIds = [] }: Props) {
  const { t } = useTranslation()
  const { fmt } = useDisplayCurrency()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const productKey = productIds.join(',')
  const memberKey = memberIds.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<Data>(buildDashboardUrl('product-fit', { teamId, weeksBack, productIds, memberIds }))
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

  const sort = useSort(data?.products ?? [], {
    name: (p) => p.name, hours: (p) => p.hours, demos: (p) => p.demos,
    fit: (p) => sharePct(p.fit, p.assessed), gap: (p) => sharePct(p.gap, p.assessed),
    competitor: (p) => p.topCompetitor?.name ?? null,
    open: (p) => p.acv.pipeline, won: (p) => p.acv.won, lost: (p) => p.acv.lost,
  }, { key: 'hours', dir: 'desc' })

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.product_fit.description')}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data || data.products.length === 0) {
    return <div className="space-y-4">{description}<p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.product_fit.empty')}</p></div>
  }

  const { totals } = data
  const hours = (n: number): string => t('leader.product_fit.hours', { n: n.toLocaleString(undefined, { maximumFractionDigits: 1 }) })
  const pct = (part: number, all: number): string => { const p = sharePct(part, all); return p === null ? '—' : `${p}%` }
  const money = (amount: number, count: number) => (
    <>{fmt(amount)}<span className={SUBTLE}>{count}</span></>
  )

  return (
    <div className="space-y-4">
      {description}

      <KpiGrid>
        <KpiCard label={t('leader.product_fit.kpi_hours')} value={hours(totals.hours)} sub={t('leader.product_fit.kpi_hours_hint', { count: data.products.length, activities: totals.activities })} Icon={Clock} color="indigo" />
        <KpiCard label={t('demos.overview.acv_open')} value={fmt(totals.acv.pipeline)} sub={t('leader.demo_outcomes.kpi_open_hint', { count: totals.deals.open })} Icon={TrendingUp} color="sky" />
        <KpiCard label={t('demos.overview.acv_won')} value={fmt(totals.acv.won)} sub={t('leader.demo_outcomes.kpi_won_hint', { count: totals.deals.won })} Icon={Trophy} color="emerald" />
        <KpiCard label={t('demos.overview.acv_lost')} value={fmt(totals.acv.lost)} sub={t('leader.demo_outcomes.kpi_lost_hint', { count: totals.deals.lost })} Icon={XCircle} color="rose" />
        {data.demos && (
          <KpiCard
            label={t('leader.product_fit.kpi_gaps')}
            value={data.mostGaps ? data.mostGaps.name : '—'}
            sub={data.mostGaps ? t('leader.product_fit.kpi_gaps_hint', { gap: data.mostGaps.gap, assessed: data.mostGaps.assessed }) : t('leader.product_fit.kpi_gaps_none')}
            Icon={AlertTriangle}
            color="amber"
          />
        )}
      </KpiGrid>

      <DashCard title={t('leader.product_fit.table_title')} sub={t('leader.product_fit.table_sub')} icon={Package}>
        <div className={DASH_TABLE_WRAP}>
          <table className={DASH_TABLE}>
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh colKey="name" sort={sort} label={t('leader.product_fit.col_product')} className="whitespace-nowrap" />
                <SortTh colKey="hours" sort={sort} align="right" label={t('leader.product_fit.col_hours')} className="whitespace-nowrap" />
                {data.demos && (
                  <>
                    <SortTh colKey="demos" sort={sort} align="right" label={t('leader.product_fit.col_demos')} className="whitespace-nowrap" />
                    <SortTh colKey="fit" sort={sort} align="right" label={t('demos.review_category.fit')} className="whitespace-nowrap" />
                    <SortTh colKey="gap" sort={sort} align="right" label={t('demos.review_category.gap')} className="whitespace-nowrap" />
                    <SortTh colKey="competitor" sort={sort} label={t('leader.product_fit.col_competitor')} className="whitespace-nowrap" />
                  </>
                )}
                <SortTh colKey="open" sort={sort} align="right" label={t('leader.product_fit.col_open')} className="whitespace-nowrap" />
                <SortTh colKey="won" sort={sort} align="right" label={t('leader.product_fit.col_won')} className="whitespace-nowrap" />
                <SortTh colKey="lost" sort={sort} align="right" label={t('leader.product_fit.col_lost')} className="whitespace-nowrap" />
              </tr>
            </thead>
            <tbody>
              {sort.sorted.map((p) => {
                const gapPct = sharePct(p.gap, p.assessed)
                return (
                  <tr key={p.id} className={DASH_TR}>
                    <td className={NAME}>{p.name}</td>
                    <td className={NUM}>{hours(p.hours)}</td>
                    {data.demos && (
                      <>
                        <td className={NUM}>{p.demos}</td>
                        <td className={NUM}>{pct(p.fit, p.assessed)}</td>
                        <td className={`${NUM} ${gapPct !== null && gapPct >= 25 ? 'font-medium text-amber-700 dark:text-amber-300' : ''}`}>{pct(p.gap, p.assessed)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-gray-600 dark:text-gray-300">
                          {p.topCompetitor ? <>{p.topCompetitor.name}<span className={SUBTLE}>{p.topCompetitor.demos}</span></> : '—'}
                        </td>
                      </>
                    )}
                    <td className={NUM}>{money(p.acv.pipeline, p.deals.open)}</td>
                    <td className={NUM}>{money(p.acv.won, p.deals.won)}</td>
                    <td className={NUM}>{money(p.acv.lost, p.deals.lost)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </DashCard>

      <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t('leader.product_fit.note')}
      </p>
    </div>
  )
}
