import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Briefcase, ExternalLink, EyeOff, Eye, X, Undo2, DollarSign, ListChecks, Building2, SearchX, Sparkles } from 'lucide-react'
import { api } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { useDisplayCurrency } from '../../lib/displayCurrency.js'
import { SfActivitiesModal } from '../salesforce/SfActivitiesModal.js'
import { ClosedLostAiReview } from './ClosedLostAiReview.js'
import type { ClosedLostAiStatus } from '../../../shared/closedLostAi.js'
import { format } from 'date-fns'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'

interface Row {
  oppId: string
  oppName: string
  accountName: string | null
  salesStage: string | null
  closeDate: string | null
  amount: string | null
  ownerName: string | null
  activityCount: number
  lastActivityAt: string
  dismissed: { by: string; at: string } | null
}

interface Props {
  teamId: string
  weeksBack: number
  productIds?: string[]
  memberIds?: string[]
  stages?: string[]
  forecast?: string[]
  acv?: string[]
}

// vNext — "Closed Lost — Needs Review" (Manager group). See CLAUDE.md §7/§13.
// Opportunities closed Lost/Duplicate that still have ImpactIQ activity
// linked — most likely because the real work moved to a different,
// replacement Opportunity. Local-Postgres-only, no live SF call, so it loads
// fast for every viewer regardless of their own SF connection.
export function ClosedLostReview({ teamId, weeksBack, productIds = [], memberIds, stages = [], forecast = [], acv = [] }: Props) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const { fmt: fmtCurrency } = useDisplayCurrency()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [showDismissed, setShowDismissed] = useState(false)
  const [drillOpp, setDrillOpp] = useState<{ id: string; name: string } | null>(null)

  const [aiOpp, setAiOpp] = useState<{ id: string; name: string } | null>(null)
  const [ai, setAi] = useState<ClosedLostAiStatus | null>(null)

  const isAllTeams = !teamId || teamId === 'all'
  // v1.618.0: leaders of the team only; anyone else is refused and sees no AI action.
  useEffect(() => {
    setAi(null)
    if (isAllTeams) return
    let current = true
    void api.get<ClosedLostAiStatus>(`/api/dashboards/closed-lost-review/ai-status?teamId=${encodeURIComponent(teamId)}`).then((res) => { if (current) setAi(res.data ?? null) })
    return () => { current = false }
  }, [teamId, isAllTeams])
  const sort = useSort(rows ?? [], {
    opp: (r) => r.oppName,
    account: (r) => r.accountName ?? '',
    stage: (r) => r.salesStage ?? '',
    close: (r) => r.closeDate ?? '',
    amount: (r) => (r.amount != null ? Number(r.amount) : null),
    owner: (r) => r.ownerName ?? '',
    activities: (r) => r.activityCount,
    last: (r) => r.lastActivityAt,
  })

  function load() {
    if (isAllTeams) { setRows(null); setLoading(false); return }
    setLoading(true)
    const url = buildDashboardUrl('closed-lost-review', {
      teamId,
      weeksBack,
      productIds,
      memberIds,
      extra: {
        stages: stages.join(','),
        forecast: forecast.join(','),
        acv: acv.join(','),
        includeDismissed: showDismissed ? 'true' : undefined,
      },
    })
    api.get<Row[]>(url).then((res) => {
      setRows(res.data ?? null)
      setLoading(false)
    })
  }

  useEffect(load, [teamId, weeksBack, productIds.join(','), memberIds?.join(','), stages.join(','), forecast.join(','), acv.join(','), showDismissed])

  async function dismiss(row: Row) {
    await api.post('/api/dashboards/closed-lost-review/dismiss', { teamId, crmOppId: row.oppId, crmOppName: row.oppName })
    setRows((prev) => (prev ? (showDismissed ? prev : prev.filter((r) => r.oppId !== row.oppId)) : prev))
    if (showDismissed) load()
  }

  async function undismiss(row: Row) {
    await api.delete('/api/dashboards/closed-lost-review/dismiss', { teamId, crmOppId: row.oppId })
    load()
  }

  if (isAllTeams) {
    return <DashboardEmptyState reason="select_team" />
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t('leader.closed_lost_review.description', { defaultValue: 'Opportunities closed Lost or Duplicate that still have ImpactIQ activity linked — most likely because the real work moved to a different Opportunity. Click a row to relink it.', context: crmCtx })}
        </p>
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <input type="checkbox" checked={showDismissed} onChange={(e) => setShowDismissed(e.target.checked)} className="h-3.5 w-3.5 rounded border-gray-300" />
          {showDismissed ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          {t('leader.closed_lost_review.show_dismissed_toggle', 'Show Dismissed')}
        </label>
      </div>

      {loading && <div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div>}
      {!loading && rows === null && <DashboardEmptyState />}
      {rows && rows.length === 0 && (
        <p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">
          {t('leader.closed_lost_review.empty_state', { defaultValue: 'Nothing needs review — no linked Opportunity is closed Lost/Duplicate right now.', context: crmCtx })}
        </p>
      )}

      {rows && rows.length > 0 && (
        <>
        <KpiGrid>
          <KpiCard label={t('leader.kpi.opportunities_to_review')} value={String(rows.filter((r) => !r.dismissed).length)} Icon={SearchX} color="rose" />
          <KpiCard label={t('leader.kpi.amount')} value={fmtCurrency(rows.reduce((s, r) => s + Number(r.amount ?? 0), 0))} Icon={DollarSign} color="emerald" />
          <KpiCard label={t('leader.kpi.linked_activities')} value={String(rows.reduce((s, r) => s + r.activityCount, 0))} Icon={ListChecks} color="sky" />
          <KpiCard label={t('leader.kpi.accounts')} value={String(new Set(rows.map((r) => r.accountName ?? '')).size)} Icon={Building2} color="violet" />
        </KpiGrid>
        <DashCard title={t('leader.closed_lost_review.title', { context: crmCtx })} icon={SearchX}>
        <div className={DASH_TABLE_WRAP}>
          <table className={DASH_TABLE}>
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh colKey="opp" sort={sort} label={t('leader.closed_lost_review.col_opp_name', { defaultValue: 'Opportunity', context: crmCtx })} />
                <SortTh colKey="account" sort={sort} label={t('leader.closed_lost_review.col_account', { defaultValue: 'Account', context: crmCtx })} />
                <SortTh colKey="stage" sort={sort} label={t('leader.closed_lost_review.col_stage', 'Stage')} />
                <SortTh colKey="close" sort={sort} label={t('leader.closed_lost_review.col_close_date', 'Close Date')} />
                <SortTh colKey="amount" sort={sort} align="right" label={t('leader.closed_lost_review.col_amount', 'Amount')} />
                <SortTh colKey="owner" sort={sort} label={t('leader.closed_lost_review.col_owner', 'Owner')} />
                <SortTh colKey="activities" sort={sort} align="center" label={t('leader.closed_lost_review.col_activity_count', 'Activities')} />
                <SortTh colKey="last" sort={sort} label={t('leader.closed_lost_review.col_last_activity', 'Last Activity')} />
                <th className="px-3 py-2 text-right" />
              </tr>
            </thead>
            <tbody>
              {sort.sorted.map((r) => (
                <tr key={r.oppId} className={`${DASH_TR} ${r.dismissed ? 'opacity-50' : ''}`}>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setDrillOpp({ id: r.oppId, name: r.oppName })}
                      className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      <Briefcase className="h-3.5 w-3.5 shrink-0" />
                      {r.oppName}
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </button>
                  </td>
                  <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{r.accountName ?? '—'}</td>
                  <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{r.salesStage ?? '—'}</td>
                  <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{r.closeDate ?? '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-700 dark:text-gray-200">{r.amount != null ? fmtCurrency(Number(r.amount)) : '—'}</td>
                  <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{r.ownerName ?? '—'}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{r.activityCount}</td>
                  <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{format(new Date(r.lastActivityAt), 'MMM d, yyyy')}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {ai && (ai.visible || ai.written.includes(r.oppId)) && (
                      <button
                        type="button"
                        onClick={() => setAiOpp({ id: r.oppId, name: r.oppName })}
                        className="mr-1.5 inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                        title={t(ai.written.includes(r.oppId) ? 'leader.lost_review.open_saved' : 'leader.lost_review.open_new')}
                        aria-label={t(ai.written.includes(r.oppId) ? 'leader.lost_review.open_saved' : 'leader.lost_review.open_new')}
                      >
                        <Sparkles className={ai.written.includes(r.oppId) ? 'h-4 w-4 text-blue-600 dark:text-blue-400' : 'h-4 w-4'} />
                      </button>
                    )}
                    {r.dismissed ? (
                      <button
                        type="button"
                        onClick={() => void undismiss(r)}
                        className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                        title={t('leader.closed_lost_review.dismissed_by', { defaultValue: 'Dismissed by {{name}} on {{date}}', name: r.dismissed.by, date: format(new Date(r.dismissed.at), 'MMM d, yyyy') })}
                      >
                        <Undo2 className="h-3 w-3" />
                        {t('leader.closed_lost_review.undismiss_button', 'Undismiss')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void dismiss(r)}
                        className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                        title={t('leader.closed_lost_review.dismiss_confirm', 'Mark as reviewed — nothing to relink here')}
                      >
                        <X className="h-3 w-3" />
                        {t('leader.closed_lost_review.dismiss_button', 'Dismiss')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </DashCard>
        </>
      )}

      {/* The Relink action lives inside this same, unmodified modal — see
          CLAUDE.md §7 — so there is exactly one Relink UI in the app. */}
      {aiOpp && (
        <ClosedLostAiReview
          key={aiOpp.id}
          teamId={teamId}
          opp={aiOpp}
          onClose={() => setAiOpp(null)}
          onWritten={() => setAi((prev) => prev && { ...prev, written: [...new Set([...prev.written, aiOpp.id])] })}
        />
      )}
      {drillOpp && (
        <SfActivitiesModal
          open={!!drillOpp}
          onClose={() => setDrillOpp(null)}
          teamId={teamId}
          whatId={drillOpp.id}
          whatType="Opportunity"
          whatName={drillOpp.name}
          onRelinked={() => { setDrillOpp(null); load() }}
        />
      )}
    </div>
  )
}
