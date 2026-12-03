import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarRange, EyeOff, Flag, Info, Layers, Package, Star, Users } from 'lucide-react'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import type { DemoDashboard, DemoDashboardOutcome } from '../../../shared/demoDashboard.js'

interface Props { teamId: string; weeksBack: number; productIds?: string[]; memberIds?: string[] }

// The Demos dashboard (docs/demos.md, phase 7, v1.525.0): the team's demos in
// the date range, by outcome, week, product and Subtype. The per-person table
// and the leaders' overall scores come back only for the teams the viewer
// leads, and never with the score on a demo of their own. It reads the demos
// already saved: no AI request.

const CARD = 'overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950'
const CARD_HEAD = 'flex items-center gap-1.5 border-b border-gray-200 px-3 py-2 text-sm font-medium text-gray-800 dark:border-gray-800 dark:text-gray-100'
const THEAD = 'bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900 dark:text-gray-400'
const ROW = 'border-t border-gray-100 dark:border-gray-900'
const NAME = 'px-3 py-2 text-gray-800 dark:text-gray-100'
const NUM = 'px-3 py-2 text-right tabular-nums text-gray-600 dark:text-gray-300'
const TRACK = 'h-2 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800'

const OUTCOME_BAR: Record<DemoDashboardOutcome, string> = {
  landed_well: 'bg-emerald-500 dark:bg-emerald-400',
  mixed: 'bg-amber-500 dark:bg-amber-400',
  did_not_land: 'bg-rose-500 dark:bg-rose-400',
  no_show: 'bg-gray-500 dark:bg-gray-400',
  rescheduled: 'bg-sky-500 dark:bg-sky-400',
  none: 'bg-gray-300 dark:bg-gray-600',
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3 text-gray-800 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100">
      <div className="text-xs font-medium uppercase tracking-wide opacity-80">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs opacity-75">{hint}</div>}
    </div>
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

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.demos_dashboard.description')}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data || data.totals.demos === 0) {
    return <div className="space-y-4">{description}<p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.demos_dashboard.empty')}</p></div>
  }

  const { totals } = data
  const landed = data.outcomes.find((o) => o.key === 'landed_well')?.count ?? 0
  const duration = (minutes: number): string => (minutes < 60
    ? t('leader.demos_dashboard.minutes', { minutes })
    : t('leader.demos_dashboard.hours_minutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }))
  const maxWeek = Math.max(1, ...data.weeks.map((w) => w.demos))
  const weekLabel = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString(i18n.language, { month: 'short', day: 'numeric', timeZone: 'UTC' })

  return (
    <div className="space-y-4">
      {description}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label={t('leader.demos_dashboard.kpi_demos')} value={String(totals.demos)} hint={t('leader.demos_dashboard.kpi_demos_hint', { held: totals.held })} />
        <Kpi label={t('leader.demos_dashboard.kpi_needs_review')} value={String(totals.needsReview)} hint={t('leader.demos_dashboard.kpi_needs_review_hint', { upcoming: totals.upcoming })} />
        <Kpi label={t('leader.demos_dashboard.kpi_landed')} value={totals.reviewed === 0 ? '—' : `${pct(landed, totals.reviewed)}%`} hint={t('leader.demos_dashboard.kpi_landed_hint', { landed, reviewed: totals.reviewed })} />
        <Kpi
          label={t('leader.demos_dashboard.kpi_presented')}
          value={totals.avgPresentedMinutes === null ? '—' : duration(totals.avgPresentedMinutes)}
          hint={totals.avgPlannedMinutes === null ? undefined : t('leader.demos_dashboard.kpi_presented_hint', { planned: duration(totals.avgPlannedMinutes) })}
        />
        <Kpi label={t('leader.demos_dashboard.kpi_templates')} value={`${pct(totals.fromTemplate, totals.demos)}%`} hint={t('leader.demos_dashboard.kpi_templates_hint', { count: totals.fromTemplate, total: totals.demos })} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className={CARD}>
          <div className={CARD_HEAD}><Flag className="h-4 w-4" />{t('leader.demos_dashboard.outcomes_title')}</div>
          <ul className="space-y-2 p-3">
            {data.outcomes.map((o) => (
              <li key={o.key} className="flex items-center gap-2 text-sm">
                <span className="w-32 shrink-0 truncate text-gray-700 dark:text-gray-200">{o.key === 'none' ? t('leader.demos_dashboard.outcome_none') : t(`demos.review.outcome.${o.key}`)}</span>
                <div className={TRACK}><div className={`h-full rounded-full ${OUTCOME_BAR[o.key]}`} style={{ width: `${pct(o.count, totals.demos)}%` }} /></div>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-gray-600 dark:text-gray-300">{o.count} · {pct(o.count, totals.demos)}%</span>
              </li>
            ))}
          </ul>
        </div>

        <div className={CARD}>
          <div className={CARD_HEAD}><CalendarRange className="h-4 w-4" />{t('leader.demos_dashboard.weeks_title')}</div>
          <ul className="space-y-2 p-3">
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
        </div>

        <div className={CARD}>
          <div className={CARD_HEAD}><Package className="h-4 w-4" />{t('leader.demos_dashboard.products_title')}</div>
          {data.products.length === 0 ? <p className="p-3 text-sm text-gray-400 dark:text-gray-500">{t('leader.demos_dashboard.products_empty')}</p> : (
            <table className="w-full text-sm">
              <thead className={THEAD}>
                <tr>
                  <th className="px-3 py-2 text-left">{t('leader.demos_dashboard.col_product')}</th>
                  <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_demos')}</th>
                  <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_held')}</th>
                  <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_landed')}</th>
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p.id} className={ROW}>
                    <td className={NAME}>{p.name}</td>
                    <td className={NUM}>{p.demos}</td>
                    <td className={NUM}>{p.held}</td>
                    <td className={NUM}>{p.landedWell}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className={CARD}>
          <div className={CARD_HEAD}><Layers className="h-4 w-4" />{t('leader.demos_dashboard.subtypes_title')}</div>
          <table className="w-full text-sm">
            <thead className={THEAD}>
              <tr>
                <th className="px-3 py-2 text-left">{t('leader.demos_dashboard.col_subtype')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_demos')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_held')}</th>
              </tr>
            </thead>
            <tbody>
              {data.subtypes.map((s) => (
                <tr key={s.name ?? ''} className={ROW}>
                  <td className={s.name === null ? 'px-3 py-2 text-gray-400 dark:text-gray-500' : NAME}>{s.name ?? t('leader.demos_dashboard.subtype_none')}</td>
                  <td className={NUM}>{s.demos}</td>
                  <td className={NUM}>{s.held}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {data.people === null ? (
        <p className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400"><Info className="h-3.5 w-3.5 shrink-0" />{t('leader.demos_dashboard.people_hidden')}</p>
      ) : (
        <div className={CARD}>
          <div className={`${CARD_HEAD} flex-wrap`}>
            <Users className="h-4 w-4" />
            {t('leader.demos_dashboard.people_title')}
            <span className="ml-auto inline-flex items-center gap-1 text-xs font-normal text-gray-500 dark:text-gray-400"><EyeOff className="h-3 w-3" />{t('leader.demos_dashboard.people_note')}</span>
          </div>
          <table className="w-full text-sm">
            <thead className={THEAD}>
              <tr>
                <th className="px-3 py-2 text-left">{t('leader.demos_dashboard.col_person')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_demos')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_held')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_reviewed')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_needs_review')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_landed')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_presented')}</th>
                <th className="px-3 py-2 text-right">{t('leader.demos_dashboard.col_score')}</th>
              </tr>
            </thead>
            <tbody>
              {data.people.map((p) => (
                <tr key={p.userId} className={ROW}>
                  <td className={NAME}>{p.name}</td>
                  <td className={NUM}>{p.demos}</td>
                  <td className={NUM}>{p.held}</td>
                  <td className={NUM}>{p.reviewed}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${p.needsReview > 0 ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-gray-600 dark:text-gray-300'}`}>{p.needsReview}</td>
                  <td className={NUM}>{p.landedWell}</td>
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
        </div>
      )}
    </div>
  )
}
