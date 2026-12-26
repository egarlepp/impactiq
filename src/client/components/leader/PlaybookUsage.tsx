import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Info, Layers, PackageOpen, Play, SkipForward, Swords, Timer, TimerReset } from 'lucide-react'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import { DashboardCardHelp } from './DashboardHelp.js'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { minutesVsPlan, skipRate, type PlaybookUsage as Data } from '../../../shared/playbookUsage.js'

interface Props { teamId: string; weeksBack: number; productIds?: string[]; memberIds?: string[] }

// Playbook Usage (v1.599.0, src/shared/playbookUsage.ts): how Playbooks
// content behaved in the demos the team ran: use cases scripted and shown,
// steps skipped or running long, competitors raised. Content level only:
// nobody is named. It reads saved data: no AI, CRM or calendar request.

const NUM = 'whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300'
const NAME = 'px-3 py-2 text-gray-800 dark:text-gray-100'
const MUTED = 'px-3 py-2 text-gray-500 dark:text-gray-400'
const OVER = 'text-rose-700 dark:text-rose-300'

export function PlaybookUsage({ teamId, weeksBack, productIds = [], memberIds = [] }: Props) {
  const { t } = useTranslation()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const productKey = productIds.join(',')
  const memberKey = memberIds.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<Data>(buildDashboardUrl('playbook-usage', { teamId, weeksBack, productIds, memberIds }))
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

  const allProducts = t('leader.playbook_usage.all_products')
  const useCaseSort = useSort(data?.useCases ?? [], {
    title: (u) => u.title, product: (u) => u.productName ?? allProducts, scripted: (u) => u.scripted, run: (u) => u.run,
    skipped: (u) => skipRate(u), plan: (u) => minutesVsPlan(u),
  }, { key: 'run', dir: 'desc' })
  const stepSort = useSort(data?.steps ?? [], {
    title: (s) => s.title, useCase: (s) => s.useCaseTitle, shown: (s) => s.shown, skipped: (s) => s.skipped,
    planned: (s) => s.plannedMinutes, actual: (s) => s.avgSeconds,
    over: (s) => (s.avgSeconds === null ? null : s.avgSeconds - s.plannedMinutes * 60),
  }, { key: 'over', dir: 'desc' })

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.playbook_usage.description')}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data) return <div className="space-y-4">{description}</div>

  const { totals } = data
  const rate = skipRate(totals)
  const pct = (n: number | null): string => (n === null ? '—' : `${n}%`)
  const mins = (seconds: number | null): string => (seconds === null ? '—' : t('leader.playbook_usage.minutes', { n: Math.round(seconds / 6) / 10 }))
  const signed = (n: number | null): string => (n === null ? '—' : t('leader.playbook_usage.minutes', { n: n > 0 ? `+${n}` : String(n) }))
  const maxCompetitor = Math.max(1, ...data.competitors.map((c) => c.demos))
  const top = data.competitors[0]

  return (
    <div className="space-y-4">
      {description}

      <KpiGrid>
        <KpiCard label={t('leader.playbook_usage.kpi_run')} value={totals.demosRun} sub={t('leader.playbook_usage.kpi_run_hint', { count: totals.demosScripted })} Icon={Play} color="indigo" />
        <KpiCard label={t('leader.playbook_usage.kpi_skipped')} value={pct(rate)} sub={t('leader.playbook_usage.kpi_skipped_hint', { skipped: totals.stepsSkipped, all: totals.stepsShown + totals.stepsSkipped })} Icon={SkipForward} color="amber" />
        <KpiCard label={t('leader.playbook_usage.kpi_long')} value={totals.stepsLong} sub={t('leader.playbook_usage.kpi_long_hint')} Icon={Timer} color="rose" />
        <KpiCard label={t('leader.playbook_usage.kpi_unused')} value={totals.useCasesUnused} sub={t('leader.playbook_usage.kpi_unused_hint', { total: data.useCases.length })} Icon={PackageOpen} color="sky" />
        <KpiCard
          label={t('leader.playbook_usage.kpi_competitor')}
          value={totals.competitorDemos}
          sub={top ? t('leader.playbook_usage.kpi_competitor_hint', { name: top.name }) : t('leader.playbook_usage.kpi_competitor_none')}
          Icon={Swords}
          color="violet"
        />
      </KpiGrid>

      {totals.demosRun === 0 && (
        <p className="rounded-lg border border-dashed border-gray-300 px-4 py-3 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">{t('leader.playbook_usage.no_runs')}</p>
      )}

      <DashCard title={t('leader.playbook_usage.use_cases_title')} sub={t('leader.playbook_usage.use_cases_sub')} icon={Layers}>
        {data.useCases.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.playbook_usage.use_cases_empty')}</p>
        ) : (
          <div className={DASH_TABLE_WRAP}>
            <table className={DASH_TABLE}>
              <thead className={DASH_THEAD}>
                <tr>
                  <SortTh colKey="title" sort={useCaseSort} label={t('leader.playbook_usage.col_use_case')} className="whitespace-nowrap" />
                  <SortTh colKey="product" sort={useCaseSort} label={t('leader.playbook_usage.col_product')} className="whitespace-nowrap" />
                  <SortTh colKey="scripted" sort={useCaseSort} align="right" label={t('leader.playbook_usage.col_scripted')} className="whitespace-nowrap" />
                  <SortTh colKey="run" sort={useCaseSort} align="right" label={t('leader.playbook_usage.col_run')} className="whitespace-nowrap" />
                  <SortTh colKey="skipped" sort={useCaseSort} align="right" label={t('leader.playbook_usage.col_skipped')} className="whitespace-nowrap" />
                  <SortTh colKey="plan" sort={useCaseSort} align="right" label={t('leader.playbook_usage.col_vs_plan')} className="whitespace-nowrap" />
                </tr>
              </thead>
              <tbody>
                {useCaseSort.sorted.map((u) => {
                  const diff = minutesVsPlan(u)
                  const unused = u.scripted === 0 && u.run === 0
                  return (
                    <tr key={u.id} className={DASH_TR}>
                      <td className={unused ? MUTED : NAME}>{u.title}</td>
                      <td className={MUTED}>{u.productName ?? allProducts}</td>
                      <td className={NUM}>{u.scripted}</td>
                      <td className={NUM}>{u.run}</td>
                      <td className={NUM}>{pct(skipRate(u))}</td>
                      <td className={`${NUM} ${diff !== null && diff > 0 ? OVER : ''}`}>{signed(diff)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </DashCard>

      <div className="grid gap-4 xl:grid-cols-3">
        <DashCard title={t('leader.playbook_usage.steps_title')} sub={t('leader.playbook_usage.steps_sub')} icon={TimerReset} className="xl:col-span-2">
          {data.steps.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.playbook_usage.steps_empty')}</p>
          ) : (
            <div className={DASH_TABLE_WRAP}>
              <table className={DASH_TABLE}>
                <thead className={DASH_THEAD}>
                  <tr>
                    <SortTh colKey="title" sort={stepSort} label={t('leader.playbook_usage.col_step')} className="whitespace-nowrap" />
                    <SortTh colKey="useCase" sort={stepSort} label={t('leader.playbook_usage.col_use_case')} className="whitespace-nowrap" />
                    <SortTh colKey="shown" sort={stepSort} align="right" label={t('leader.playbook_usage.col_shown')} className="whitespace-nowrap" />
                    <SortTh colKey="skipped" sort={stepSort} align="right" label={t('leader.playbook_usage.col_times_skipped')} className="whitespace-nowrap" />
                    <SortTh colKey="planned" sort={stepSort} align="right" label={t('leader.playbook_usage.col_planned')} className="whitespace-nowrap" />
                    <SortTh colKey="actual" sort={stepSort} align="right" label={t('leader.playbook_usage.col_actual')} className="whitespace-nowrap" />
                  </tr>
                </thead>
                <tbody>
                  {stepSort.sorted.map((s) => (
                    <tr key={s.id} className={DASH_TR}>
                      <td className={NAME}>
                        <span className="inline-flex items-center gap-1.5">
                          {s.long && <Timer className={`h-3.5 w-3.5 shrink-0 ${OVER}`} aria-label={t('leader.playbook_usage.long_mark')} />}
                          {s.title}
                        </span>
                      </td>
                      <td className={MUTED}>{s.useCaseTitle ?? '—'}</td>
                      <td className={NUM}>{s.shown}</td>
                      <td className={NUM}>{s.skipped}</td>
                      <td className={NUM}>{t('leader.playbook_usage.minutes', { n: s.plannedMinutes })}</td>
                      <td className={`${NUM} ${s.long ? OVER : ''}`}>{mins(s.avgSeconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashCard>

        <DashCard title={t('leader.playbook_usage.competitors_title')} sub={t('leader.playbook_usage.competitors_sub')} icon={Swords} actions={<DashboardCardHelp card="playbook_competitors" title={t('leader.playbook_usage.competitors_title')} />}>
          {data.competitors.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.playbook_usage.competitors_empty')}</p>
          ) : (
            <ul className="space-y-2.5">
              {data.competitors.map((c) => (
                <li key={c.name}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-gray-800 dark:text-gray-100">{c.name}</span>
                    <span className="tabular-nums text-gray-500 dark:text-gray-400">{c.demos}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
                    <div className="h-full rounded bg-violet-500 dark:bg-violet-400" style={{ width: `${(c.demos / maxCompetitor) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DashCard>
      </div>

      <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t('leader.playbook_usage.note')}
      </p>
    </div>
  )
}
