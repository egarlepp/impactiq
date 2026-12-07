import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, CalendarClock, CalendarX2, Link2Off, MonitorX, Users } from 'lucide-react'
import { format } from 'date-fns'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import type { DemoOrphanReason, DemoOrphanRow, DemoOrphans } from '../../../shared/demoOrphans.js'

interface Props { teamId: string; memberIds?: string[] }

// Orphaned Demos (v1.545.0, src/shared/demoOrphans.ts): demos whose activity
// was deleted and not replaced, or whose CRM record the nightly check reports
// as deleted. Only the demo's owner can link another activity, on the demo
// itself; this table links there. No date filter: a demo is orphaned now or
// it isn't. Reads saved data only, no AI request.

const PILL = 'inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium'
const REASON_PILL: Record<DemoOrphanReason, string> = {
  activity_deleted: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  record_deleted: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
  account_deleted: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
}

export function DemosOrphaned({ teamId, memberIds = [] }: Props) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const [data, setData] = useState<DemoOrphans | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const memberKey = memberIds.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<DemoOrphans>(buildDashboardUrl('demos-orphaned', { teamId, memberIds }))
      .then((res) => {
        if (stale) return
        setData(res.data ?? null)
        setError(res.error ? localizeError(res.error) : null)
      })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
    // memberIds is tracked by its joined key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, memberKey])

  const sort = useSort(data?.rows ?? [], {
    demo: (r) => r.title,
    owner: (r) => r.ownerName,
    team: (r) => r.teamName,
    date: (r) => r.at,
    status: (r) => r.status,
    reason: (r) => r.reasons.join(','),
    activity: (r) => r.deletedActivity?.deletedAt ?? null,
    record: (r) => r.record?.name ?? null,
  })

  function recordType(type: string | null): string {
    if (type === 'Opportunity') return t('sf.opportunity', { context: crmCtx })
    if (type === 'Account') return t('sf.account', { context: crmCtx })
    return type ?? '—'
  }

  function reasonLabel(r: DemoOrphanRow, reason: DemoOrphanReason): string {
    if (reason === 'activity_deleted') return t('leader.demos_orphaned.reason_activity')
    // v1.549.0: the Account (Company) behind the demo's Opportunity (Deal).
    if (reason === 'account_deleted') return t('leader.demos_orphaned.reason_record', { record: recordType('Account') })
    return t('leader.demos_orphaned.reason_record', { record: recordType(r.record?.type ?? null) })
  }

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.demos_orphaned.description', { context: crmCtx })}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data) return <div className="space-y-4">{description}<DashboardEmptyState /></div>
  if (data.rows.length === 0) {
    return <div className="space-y-4">{description}<p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.demos_orphaned.empty')}</p></div>
  }

  const { totals } = data
  return (
    <div className="space-y-4">
      {description}
      <KpiGrid>
        <KpiCard label={t('leader.demos_orphaned.kpi_demos')} value={String(totals.demos)} Icon={MonitorX} color="rose" />
        <KpiCard label={t('leader.demos_orphaned.kpi_activity')} value={String(totals.activityDeleted)} Icon={CalendarX2} color="amber" />
        <KpiCard label={t('leader.demos_orphaned.kpi_record', { context: crmCtx })} value={String(totals.recordDeleted)} Icon={Link2Off} color="orange" />
        <KpiCard label={t('leader.demos_orphaned.kpi_upcoming')} value={String(totals.upcoming)} sub={t('leader.demos_orphaned.kpi_upcoming_hint')} Icon={CalendarClock} color="sky" />
        <KpiCard label={t('leader.kpi.people_affected')} value={String(new Set(data.rows.map((r) => r.ownerId)).size)} Icon={Users} color="violet" />
      </KpiGrid>
      <DashCard title={t('leader.demos_orphaned.title')} icon={MonitorX}>
        <div className={DASH_TABLE_WRAP}>
          <table className={DASH_TABLE}>
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh colKey="demo" sort={sort} label={t('leader.demos_orphaned.col_demo')} />
                <SortTh colKey="owner" sort={sort} label={t('leader.demos_orphaned.col_owner')} />
                <SortTh colKey="team" sort={sort} label={t('leader.demos_orphaned.col_team')} />
                <SortTh colKey="date" sort={sort} label={t('leader.demos_orphaned.col_date')} />
                <SortTh colKey="status" sort={sort} label={t('leader.demos_orphaned.col_status')} />
                <SortTh colKey="reason" sort={sort} label={t('leader.demos_orphaned.col_reason')} />
                <SortTh colKey="activity" sort={sort} label={t('leader.demos_orphaned.col_activity')} />
                <SortTh colKey="record" sort={sort} label={t('leader.demos_orphaned.col_record', { context: crmCtx })} />
              </tr>
            </thead>
            <tbody>
              {sort.sorted.map((r) => {
                const recordGone = r.reasons.includes('record_deleted')
                const accountGone = r.reasons.includes('account_deleted')
                return (
                  <tr key={r.id} className={`${DASH_TR} align-top`}>
                    <td className="px-3 py-2">
                      <Link to={`/demos/${r.id}`} className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400">
                        {r.title}
                        <ArrowUpRight className="h-3 w-3 shrink-0" />
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{r.ownerName}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{r.teamName}</td>
                    <td className="px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{r.at ? format(new Date(r.at), 'yyyy-MM-dd') : '—'}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{t(`leader.demos_orphaned.status_${r.status}`)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-col gap-1">
                        {r.reasons.map((reason) => (
                          <span key={reason} className={`${PILL} ${REASON_PILL[reason]}`}>
                            {reason === 'activity_deleted' ? <CalendarX2 className="h-3 w-3 shrink-0" /> : <Link2Off className="h-3 w-3 shrink-0" />}
                            {reasonLabel(r, reason)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-200">
                      {r.deletedActivity ? (
                        <div className="flex flex-col">
                          <span className="text-gray-500 line-through dark:text-gray-400">{r.deletedActivity.title ?? t('leader.demos_orphaned.deleted_activity')}</span>
                          <span className="text-xs text-gray-400 dark:text-gray-500">{t('leader.demos_orphaned.deleted_on', { date: format(new Date(r.deletedActivity.deletedAt), 'yyyy-MM-dd') })}</span>
                        </div>
                      ) : <span className="text-gray-400 dark:text-gray-500">{t('leader.demos_orphaned.activity_linked')}</span>}
                    </td>
                    <td className="px-3 py-2">
                      {r.record ? (
                        <div className="flex flex-col">
                          <span className={recordGone ? 'text-rose-700 line-through dark:text-rose-300' : 'text-gray-700 dark:text-gray-200'}>{r.record.name ?? '—'}</span>
                          <span className="text-xs text-gray-400 dark:text-gray-500">{recordType(r.record.type)}</span>
                          {r.record.type === 'Opportunity' && r.record.accountName && (
                            <span className={`text-xs ${accountGone ? 'text-rose-700 line-through dark:text-rose-300' : 'text-gray-500 dark:text-gray-400'}`}>
                              {r.record.accountName} · {recordType('Account')}
                            </span>
                          )}
                        </div>
                      ) : <span className="text-gray-400 dark:text-gray-500">{t('leader.demos_orphaned.no_record')}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </DashCard>
    </div>
  )
}
