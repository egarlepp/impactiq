import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlarmClock, ArrowUpRight, CalendarClock, CalendarDays, ClipboardCheck, FileAudio, Info, ListChecks, ListTodo, type LucideIcon } from 'lucide-react'
import { format } from 'date-fns'
import { KpiCard, KpiGrid, DashCard, DASH_TABLE_WRAP, DASH_TABLE, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import { api, localizeError } from '../../lib/api.js'
import { buildDashboardUrl } from '../../lib/dashboard-fetch.js'
import { Spinner } from '../ui/spinner.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { ReviewChoiceGlyph } from '../demos/ReviewChoiceGlyph.js'
import {
  daysBetween, followThroughStatus, sortFollowThrough, summarizeFollowThrough,
  type FollowThroughData, type FollowThroughItem, type FollowThroughStatus,
} from '../../../shared/demoFollowThrough.js'

interface Props { teamId: string; productIds?: string[]; memberIds?: string[] }

// Demo Follow-Through (v1.597.0, src/shared/demoFollowThrough.ts): what is
// still open after the team's demos: follow-ups not ticked off, demos that are
// over with no review, and held demos with no call transcript. No date range:
// an item is open now or it is not. Overdue and due soon are worked out here,
// against the reader's own day. It reads saved data: no AI, CRM or calendar request.

const PILL = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'
const STATUS: Record<FollowThroughStatus, { Icon: LucideIcon; cls: string }> = {
  overdue:       { Icon: AlarmClock,     cls: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200' },
  due_soon:      { Icon: CalendarClock,  cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
  upcoming:      { Icon: CalendarDays,   cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200' },
  no_date:       { Icon: ListTodo,       cls: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
  needs_review:  { Icon: ClipboardCheck, cls: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200' },
  no_transcript: { Icon: FileAudio,      cls: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200' },
}
const STATUS_ORDER: Record<FollowThroughStatus, number> = { overdue: 0, needs_review: 1, due_soon: 2, no_transcript: 3, upcoming: 4, no_date: 5 }

type Row = FollowThroughItem & { status: FollowThroughStatus; rowKey: string }

export function DemoFollowThrough({ teamId, productIds = [], memberIds = [] }: Props) {
  const { t } = useTranslation()
  const [data, setData] = useState<FollowThroughData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const productKey = productIds.join(',')
  const memberKey = memberIds.join(',')
  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    api.get<FollowThroughData>(buildDashboardUrl('demo-follow-through', { teamId, productIds, memberIds }))
      .then((res) => {
        if (stale) return
        setData(res.data ?? null)
        setError(res.error ? localizeError(res.error) : null)
      })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
    // productIds / memberIds are tracked by their joined keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, productKey, memberKey])

  // The reader's own day: a follow-up's due date is a day, not a time.
  const today = format(new Date(), 'yyyy-MM-dd')
  const rows = useMemo<Row[]>(() => sortFollowThrough(data?.items ?? [], today).map((item, i) => ({
    ...item, status: followThroughStatus(item, today), rowKey: `${item.demoId}-${item.kind}-${i}`,
  })), [data, today])
  const totals = useMemo(() => summarizeFollowThrough(data?.items ?? [], today), [data, today])

  const itemLabel = (r: Row): string => (
    r.kind === 'follow_up' ? r.text ?? '' : t(`leader.demo_follow_through.item_${r.kind}`))
  const sort = useSort(rows, {
    due: (r) => r.due,
    item: (r) => itemLabel(r),
    demo: (r) => r.demoTitle,
    date: (r) => r.demoAt,
    owner: (r) => r.ownerName,
    status: (r) => STATUS_ORDER[r.status],
  })

  const description = <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.demo_follow_through.description')}</p>
  if (loading) return <div className="space-y-4">{description}<div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div></div>
  if (error) return <div className="space-y-4">{description}<DashboardEmptyState reason="custom" message={error} /></div>
  if (!data) return <div className="space-y-4">{description}</div>

  const { followUps } = data
  const donePct = followUps.total === 0 ? null : Math.round((followUps.done / followUps.total) * 100)
  const statusText = (r: Row): string => {
    if (r.status === 'overdue') return t('leader.demo_follow_through.status_overdue', { count: daysBetween(r.due!, today) })
    if (r.status === 'due_soon') {
      const left = daysBetween(today, r.due!)
      return left === 0 ? t('leader.demo_follow_through.status_due_today') : t('leader.demo_follow_through.status_due_soon', { count: left })
    }
    return t(`leader.demo_follow_through.status_${r.status}`)
  }

  return (
    <div className="space-y-4">
      {description}

      <KpiGrid>
        <KpiCard
          label={t('leader.demo_follow_through.kpi_overdue')}
          value={totals.overdue}
          sub={totals.overdue === 0 ? t('leader.demo_follow_through.kpi_overdue_none') : t('leader.demo_follow_through.kpi_overdue_hint', { count: totals.oldestOverdueDays })}
          Icon={AlarmClock}
          color="rose"
        />
        <KpiCard label={t('leader.demo_follow_through.kpi_due_soon')} value={totals.dueSoon} sub={t('leader.demo_follow_through.kpi_due_soon_hint', { open: totals.openFollowUps })} Icon={CalendarClock} color="amber" />
        <KpiCard label={t('leader.demo_follow_through.kpi_review')} value={totals.needsReview} sub={t('leader.demo_follow_through.kpi_review_hint')} Icon={ClipboardCheck} color="violet" />
        {data.transcripts && (
          <KpiCard label={t('leader.demo_follow_through.kpi_transcript')} value={totals.noTranscript} sub={t('leader.demo_follow_through.kpi_transcript_hint')} Icon={FileAudio} color="teal" />
        )}
        <KpiCard
          label={t('leader.demo_follow_through.kpi_done')}
          value={donePct === null ? '—' : `${donePct}%`}
          sub={t('leader.demo_follow_through.kpi_done_hint', { done: followUps.done, total: followUps.total })}
          Icon={ListChecks}
          color="emerald"
        />
      </KpiGrid>

      <DashCard title={t('leader.demo_follow_through.table_title')} sub={t('leader.demo_follow_through.table_sub', { items: rows.length, demos: totals.demos })} icon={ListTodo}>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400 dark:text-gray-500">{t('leader.demo_follow_through.empty')}</p>
        ) : (
          <div className={DASH_TABLE_WRAP}>
            <table className={DASH_TABLE}>
              <thead className={DASH_THEAD}>
                <tr>
                  <SortTh colKey="status" sort={sort} label={t('leader.demo_follow_through.col_status')} className="whitespace-nowrap" />
                  <SortTh colKey="item" sort={sort} label={t('leader.demo_follow_through.col_item')} className="whitespace-nowrap" />
                  <SortTh colKey="due" sort={sort} label={t('leader.demo_follow_through.col_due')} className="whitespace-nowrap" />
                  <SortTh colKey="demo" sort={sort} label={t('leader.demos_orphaned.col_demo')} className="whitespace-nowrap" />
                  <SortTh colKey="date" sort={sort} label={t('leader.demo_follow_through.col_date')} className="whitespace-nowrap" />
                  <SortTh colKey="owner" sort={sort} label={t('leader.demos_orphaned.col_owner')} className="whitespace-nowrap" />
                </tr>
              </thead>
              <tbody>
                {sort.sorted.map((r) => {
                  const s = STATUS[r.status]
                  return (
                    <tr key={r.rowKey} className={`${DASH_TR} align-top`}>
                      <td className="px-3 py-2">
                        <span className={`${PILL} ${s.cls}`}><s.Icon className="h-3 w-3 shrink-0" />{statusText(r)}</span>
                      </td>
                      <td className="px-3 py-2 text-gray-800 dark:text-gray-100">
                        <span className="inline-flex items-start gap-1.5">
                          {r.kind === 'follow_up' && <ReviewChoiceGlyph item={r} className="mt-0.5 h-3.5 w-3.5" />}
                          {itemLabel(r)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{r.due ?? '—'}</td>
                      <td className="px-3 py-2">
                        <Link to={`/demos/${r.demoId}`} className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400">
                          {r.demoTitle}
                          <ArrowUpRight className="h-3 w-3 shrink-0" />
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{r.demoAt ? format(new Date(r.demoAt), 'yyyy-MM-dd') : '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-700 dark:text-gray-200">{r.ownerName ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </DashCard>

      <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t('leader.demo_follow_through.note')}
      </p>
    </div>
  )
}
