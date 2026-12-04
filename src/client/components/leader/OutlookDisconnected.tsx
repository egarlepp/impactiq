import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MailX, ArrowUpRight, Clock, Users, Hourglass } from 'lucide-react'
import { format } from 'date-fns'
import { api } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { Badge } from '../ui/badge.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'

interface Row {
  id: string
  title: string
  startDatetime: string
  effortHours: string
  ownerId: string
  ownerName: string
  teamId: string
  teamName: string
  subtypeName: string | null
  activityTypeName: string | null
  activityTypeColor: string | null
  activityTypeIcon: string | null
  outlookDeletedAt: string | null
  createdAt: string
}

interface Props { teamId: string; memberIds?: string[] }

// v1.362.0: leader-dashboard counterpart to SfDisconnected.tsx (CLAUDE.md §7/§13),
// for the other side of the same "link went away" problem — an approved
// activity whose OUTLOOK meeting (not a Salesforce record) was deleted, still
// awaiting the owner's Keep/Delete decision (§10). Read-only, same as the SF
// dashboard: a leader/admin can see the queue and how long it's been sitting,
// but the actual Keep/Delete stays with the owning contributor (this table
// only deep-links to the activity's own week, it never acts on someone
// else's row directly — leaders cannot edit contributor activities, §5).
export function OutlookDisconnected({ teamId, memberIds = [] }: Props) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    setRows(null)
    api.get<Row[]>(buildDashboardUrl('outlook-disconnected', { teamId, memberIds }))
      .then((res) => setRows(res.data ?? null))
      .finally(() => setLoading(false))
  }, [teamId, memberIds.join(',')])
  const sort = useSort(rows ?? [], {
    activity: (r) => r.title,
    type: (r) => r.activityTypeName ?? '',
    owner: (r) => r.ownerName,
    team: (r) => r.teamName,
    date: (r) => r.startDatetime,
    hours: (r) => Number(r.effortHours),
    flagged: (r) => r.outlookDeletedAt ?? '',
  })
  const oldestFlag = (rows ?? []).reduce<string | null>((o, r) => (r.outlookDeletedAt && (!o || r.outlookDeletedAt < o) ? r.outlookDeletedAt : o), null)
  const oldestDays = oldestFlag ? Math.max(0, Math.floor((Date.now() - new Date(oldestFlag).getTime()) / 86400000)) : null

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {t('leader.outlook_disconnected.description', 'Approved activities whose Outlook meeting has been deleted from the calendar — still awaiting the owner’s Keep or Delete decision (My Settings → Activities page banner). Checked whenever the calendar syncs.')}
      </p>

      {loading && <div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div>}
      {!loading && rows === null && <DashboardEmptyState />}
      {rows && rows.length === 0 && (
        <p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">
          {t('leader.outlook_disconnected.empty', 'No pending decisions found — every approved activity is still matched to a real Outlook meeting.')}
        </p>
      )}

      {rows && rows.length > 0 && (
        <>
        <KpiGrid className="xl:grid-cols-4">
          <KpiCard label={t('leader.kpi.pending_decisions')} value={String(rows.length)} Icon={MailX} color="orange" />
          <KpiCard label={t('leader.kpi.hours_affected')} value={`${rows.reduce((s, r) => s + Number(r.effortHours), 0).toFixed(1)}h`} Icon={Clock} color="indigo" />
          <KpiCard label={t('leader.kpi.people_affected')} value={String(new Set(rows.map((r) => r.ownerId)).size)} Icon={Users} color="sky" />
          <KpiCard label={t('leader.kpi.oldest_flag')} value={oldestDays == null ? '—' : t('leader.kpi.days_ago', { count: oldestDays })} Icon={Hourglass} color="rose" />
        </KpiGrid>
        <DashCard title={t('leader.outlook_disconnected.title')} icon={MailX}>
        <div className={DASH_TABLE_WRAP}>
          <table className={DASH_TABLE}>
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh colKey="activity" sort={sort} label={t('leader.outlook_disconnected.col_activity', 'Activity')} />
                <SortTh colKey="type" sort={sort} label={t('leader.outlook_disconnected.col_type', 'Type')} />
                <SortTh colKey="owner" sort={sort} label={t('leader.outlook_disconnected.col_owner', 'Owner')} />
                <SortTh colKey="team" sort={sort} label={t('leader.outlook_disconnected.col_team', 'Team')} />
                <SortTh colKey="date" sort={sort} label={t('leader.outlook_disconnected.col_date', 'Date')} />
                <SortTh colKey="hours" sort={sort} label={t('leader.outlook_disconnected.col_hours', 'Hours')} />
                <SortTh colKey="flagged" sort={sort} label={t('leader.outlook_disconnected.col_deleted', 'Flagged')} />
              </tr>
            </thead>
            <tbody>
              {sort.sorted.map((r) => {
                const dayKey = format(new Date(r.startDatetime), 'yyyy-MM-dd')
                return (
                  <tr key={r.id} className={`${DASH_TR} align-top`}>
                    <td className="px-3 py-2">
                      <a
                        href={`/activities?openActivityId=${r.id}&startDate=${dayKey}`}
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {r.title}
                        <ArrowUpRight className="h-3 w-3 shrink-0" />
                      </a>
                      {r.subtypeName && (
                        <span className="ml-2 text-xs text-gray-400 dark:text-gray-500">{r.subtypeName}</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {r.activityTypeName && (
                        <Badge
                          variant="secondary"
                          className="gap-1"
                          style={r.activityTypeColor ? { backgroundColor: r.activityTypeColor, color: '#fff', borderColor: r.activityTypeColor } : undefined}
                        >
                          {r.activityTypeIcon && <DynamicIcon name={r.activityTypeIcon} className="h-3 w-3" />}
                          {r.activityTypeName}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{r.ownerName}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{r.teamName}</td>
                    <td className="px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{dayKey}</td>
                    <td className="px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{Number(r.effortHours).toFixed(1)}h</td>
                    <td className="px-3 py-2">
                      <span
                        className="inline-flex w-fit items-center gap-1.5 rounded-full border border-orange-300 bg-orange-50 px-2 py-0.5 text-xs text-orange-700 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-300"
                        title={r.outlookDeletedAt ? new Date(r.outlookDeletedAt).toLocaleString() : undefined}
                      >
                        <MailX className="h-3 w-3 shrink-0" />
                        {r.outlookDeletedAt ? format(new Date(r.outlookDeletedAt), 'MMM d, yyyy') : '—'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        </DashCard>
        </>
      )}
    </div>
  )
}
