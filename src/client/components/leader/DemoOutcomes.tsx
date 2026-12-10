import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Briefcase, FlaskConical, Gauge, Info, ListChecks, Presentation, TrendingUp, Trophy, XCircle } from 'lucide-react'
import { format } from 'date-fns'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import { AcvOutcomePill } from './acvSplit.js'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { useDisplayCurrency } from '../../lib/displayCurrency.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { useProjectsEnabled } from '../../store/evaluationSource.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { winRate, type DemoOutcomeAssessment, type DemoOutcomeCounts, type DemoOutcomes as Data } from '../../../shared/demoOutcomes.js'

interface Props { teamId: string; weeksBack: number; productIds?: string[]; memberIds?: string[] }

// Demo Outcomes (v1.596.0, src/shared/demoOutcomes.ts): the deals behind the
// team's held demos and what they did next, by the Technical Assessment and
// the Next Step of each deal's latest demo. Team level only: nobody is named.
// It reads saved data: no AI, CRM or calendar request.

const NUM = 'px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300'
const NAME = 'whitespace-nowrap px-3 py-2 text-gray-800 dark:text-gray-100'
const SEG = { won: 'bg-emerald-500 dark:bg-emerald-400', lost: 'bg-rose-400 dark:bg-rose-400', open: 'bg-sky-400 dark:bg-sky-500' } as const

/** One stacked bar: won, lost and open deals as shares of the widest row. */
function OutcomeBar({ c, max }: { c: DemoOutcomeCounts; max: number }) {
  const w = (n: number): string => `${max === 0 ? 0 : (n / max) * 100}%`
  return (
    <div className="flex h-2.5 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
      <div className={SEG.won} style={{ width: w(c.won) }} />
      <div className={SEG.lost} style={{ width: w(c.lost) }} />
      <div className={SEG.open} style={{ width: w(c.open) }} />
    </div>
  )
}

export function DemoOutcomes({ teamId, weeksBack, productIds = [], memberIds = [] }: Props) {
  const { t } = useTranslation()
  const { fmt } = useDisplayCurrency()
  const projectsOn = useProjectsEnabled()
  const crmCtx = useCrmLabelContext()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const productKey = productIds.join(',')
  const memberKey = memberIds.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<Data>(buildDashboardUrl('demo-outcomes', { teamId, weeksBack, productIds, memberIds }))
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

  const assessmentLabel = (k: DemoOutcomeAssessment): string => (
    k === 'none' ? t('leader.demo_outcomes.assessment_none') : k === 'other' ? t('leader.demos_dashboard.category_other') : t(`demos.review_category.${k}`))
  const stepLabel = (s: { key: string | null; label: string | null } | null): string => (
    !s ? t('leader.demo_outcomes.step_none') : s.key ? t(`demos.review_choice.${s.key}`) : s.label ?? '')

  const stepSort = useSort(data?.nextSteps ?? [], {
    step: (s) => stepLabel(s), deals: (s) => s.deals, won: (s) => s.won, lost: (s) => s.lost, open: (s) => s.open, rate: (s) => winRate(s),
  }, { key: 'deals', dir: 'desc' })
  const dealSort = useSort(data?.deals ?? [], {
    name: (d) => d.name, account: (d) => d.accountName, demos: (d) => d.demos, last: (d) => d.lastDemoAt,
    assessment: (d) => assessmentLabel(d.assessment), step: (d) => stepLabel(d.nextStep), stage: (d) => d.stage, acv: (d) => d.acv,
  }, { key: 'acv', dir: 'desc' })

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.demo_outcomes.description')}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data || data.totals.demosHeld === 0) {
    return <div className="space-y-4">{description}<p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.demo_outcomes.empty')}</p></div>
  }

  const { totals } = data
  const maxAssessment = Math.max(1, ...data.assessments.map((a) => a.deals))
  const rate = (c: DemoOutcomeCounts): string => { const r = winRate(c); return r === null ? '—' : `${r}%` }

  return (
    <div className="space-y-4">
      {description}

      <KpiGrid>
        <KpiCard label={t('leader.demo_outcomes.kpi_held')} value={totals.demosHeld} sub={t('leader.demo_outcomes.kpi_held_hint', { deals: totals.deals, none: totals.demosWithoutDeal })} Icon={Presentation} color="indigo" />
        <KpiCard label={t('demos.overview.acv_open')} value={fmt(totals.acv.pipeline)} sub={t('leader.demo_outcomes.kpi_open_hint', { count: totals.open })} Icon={TrendingUp} color="sky" />
        <KpiCard label={t('demos.overview.acv_won')} value={fmt(totals.acv.won)} sub={t('leader.demo_outcomes.kpi_won_hint', { count: totals.won })} Icon={Trophy} color="emerald" />
        <KpiCard label={t('demos.overview.acv_lost')} value={fmt(totals.acv.lost)} sub={t('leader.demo_outcomes.kpi_lost_hint', { count: totals.lost })} Icon={XCircle} color="rose" />
        {projectsOn && (
          <KpiCard
            label={t('leader.demo_outcomes.kpi_eval')}
            value={totals.evalRequested === 0 ? '—' : t('leader.demo_outcomes.kpi_eval_value', { started: totals.evalStarted, requested: totals.evalRequested })}
            sub={t('leader.demo_outcomes.kpi_eval_hint')}
            Icon={FlaskConical}
            color="violet"
          />
        )}
      </KpiGrid>

      {totals.deals === 0 ? (
        <p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.demo_outcomes.no_deals')}</p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <DashCard title={t('leader.demo_outcomes.assessments_title')} icon={Gauge} sub={t('leader.demo_outcomes.assessments_sub')}>
              <ul className="space-y-2.5">
                {data.assessments.map((a) => (
                  <li key={a.key}>
                    <div className="mb-1 flex justify-between gap-2 text-xs">
                      <span className="font-medium text-gray-700 dark:text-gray-200">{assessmentLabel(a.key)}</span>
                      <span className="tabular-nums text-gray-500 dark:text-gray-400">{t('leader.demo_outcomes.bar_note', { won: a.won, lost: a.lost, open: a.open })}</span>
                    </div>
                    <OutcomeBar c={a} max={maxAssessment} />
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-3 text-xs text-gray-600 dark:text-gray-300">
                {(['won', 'lost', 'open'] as const).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${SEG[k]}`} />{t(`leader.demo_outcomes.legend_${k}`)}</span>
                ))}
              </div>
            </DashCard>

            <DashCard title={t('leader.demo_outcomes.steps_title')} icon={ListChecks} sub={t('leader.demo_outcomes.steps_sub')}>
              <div className={DASH_TABLE_WRAP}>
                <table className={DASH_TABLE}>
                  <thead className={DASH_THEAD}>
                    <tr>
                      <SortTh className="whitespace-nowrap" colKey="step" sort={stepSort} label={t('leader.demo_outcomes.col_step')} />
                      <SortTh className="whitespace-nowrap" colKey="deals" sort={stepSort} label={t('leader.demo_outcomes.col_deals')} align="right" />
                      <SortTh className="whitespace-nowrap" colKey="won" sort={stepSort} label={t('leader.demo_outcomes.col_won')} align="right" />
                      <SortTh className="whitespace-nowrap" colKey="lost" sort={stepSort} label={t('leader.demo_outcomes.col_lost')} align="right" />
                      <SortTh className="whitespace-nowrap" colKey="open" sort={stepSort} label={t('leader.demo_outcomes.col_open')} align="right" />
                      <SortTh className="whitespace-nowrap" colKey="rate" sort={stepSort} label={t('leader.demo_outcomes.col_rate')} align="right" title={t('leader.demo_outcomes.rate_hint')} />
                    </tr>
                  </thead>
                  <tbody>
                    {stepSort.sorted.map((s) => (
                      <tr key={`${s.key ?? ''}|${s.label ?? ''}`} className={DASH_TR}>
                        <td className={NAME}>{stepLabel(s.key || s.label ? s : null)}</td>
                        <td className={NUM}>{s.deals}</td>
                        <td className={NUM}>{s.won}</td>
                        <td className={NUM}>{s.lost}</td>
                        <td className={NUM}>{s.open}</td>
                        <td className={NUM}>{rate(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </DashCard>
          </div>

          <DashCard title={t('leader.demo_outcomes.deals_title')} icon={Briefcase}>
            <div className={DASH_TABLE_WRAP}>
              <table className={DASH_TABLE}>
                <thead className={DASH_THEAD}>
                  <tr>
                    <SortTh className="whitespace-nowrap" colKey="name" sort={dealSort} label={t('sf.opportunity', { context: crmCtx })} />
                    <SortTh className="whitespace-nowrap" colKey="account" sort={dealSort} label={t('sf.account', { context: crmCtx })} />
                    <SortTh className="whitespace-nowrap" colKey="demos" sort={dealSort} label={t('leader.demo_outcomes.col_demos')} align="right" />
                    <SortTh className="whitespace-nowrap" colKey="last" sort={dealSort} label={t('leader.demo_outcomes.col_last')} />
                    <SortTh className="whitespace-nowrap" colKey="assessment" sort={dealSort} label={t('leader.demo_outcomes.col_assessment')} />
                    <SortTh className="whitespace-nowrap" colKey="step" sort={dealSort} label={t('leader.demo_outcomes.col_step')} />
                    <SortTh className="whitespace-nowrap" colKey="stage" sort={dealSort} label={t('leader.demo_outcomes.col_stage')} />
                    <SortTh className="whitespace-nowrap" colKey="acv" sort={dealSort} label={t('leader.demo_outcomes.col_acv')} align="right" />
                  </tr>
                </thead>
                <tbody>
                  {dealSort.sorted.map((d, i) => (
                    <tr key={i} className={DASH_TR}>
                      <td className={NAME}>{d.name ?? '—'}</td>
                      <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{d.accountName ?? '—'}</td>
                      <td className={NUM}>{d.demos}</td>
                      <td className="px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{format(new Date(d.lastDemoAt), 'yyyy-MM-dd')}</td>
                      <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{assessmentLabel(d.assessment)}</td>
                      <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{d.nextStep ? stepLabel(d.nextStep) : '—'}</td>
                      <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{d.stage ?? '—'}<AcvOutcomePill outcome={d.outcome} /></td>
                      <td className={NUM}>{fmt(d.acv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DashCard>
        </>
      )}

      <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{t('leader.demo_outcomes.note')}{totals.excludedDeals > 0 ? ` ${t('leader.demo_outcomes.note_excluded', { count: totals.excludedDeals })}` : ''}</span>
      </p>
    </div>
  )
}
