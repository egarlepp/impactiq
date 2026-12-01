import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, ListChecks, Presentation } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { groupDemosByDate, groupDemosByStatus } from '../../../shared/demoBoard.js'
import type { DemoSummary } from '../../../shared/demoRecord.js'
import { DemoStatusPill, formatDemoTime } from './demoUi.js'

// The left pane of the Demos page: the demos, grouped by date (Today, This
// week, All time) or by status, or only the ones waiting for a review.

export type DemoListGroup = 'date' | 'status' | 'review'

const GROUP_LABEL = 'flex items-center gap-1 px-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const TOGGLE = 'inline-flex h-7 items-center justify-center gap-1 rounded-md border px-1.5 text-xs transition-colors'
const TOGGLE_OFF = 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
const TOGGLE_ON = 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'

function Item({ demo, selected, showOwner, href }: { demo: DemoSummary; selected: boolean; showOwner: boolean; href: string }) {
  const { t, i18n } = useTranslation()
  return (
    <Link
      to={href}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'flex flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors',
        selected
          ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/40'
          : 'border-gray-200 bg-white hover:border-indigo-200 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-indigo-800',
      )}
    >
      <span className="break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{demo.title}</span>
      <span className="text-xs text-gray-500 dark:text-gray-400">
        {demo.scheduledStart ? formatDemoTime(demo.scheduledStart, i18n.language) : t('demos.no_time')}
        {showOwner && !demo.isOwner && ` · ${demo.ownerName}`}
      </span>
      <span><DemoStatusPill demo={demo} /></span>
    </Link>
  )
}

export function DemoSideList({ demos, selectedId, scope, group, onGroup, reviewCount, hrefFor }: {
  demos: DemoSummary[]
  selectedId: string | null
  scope: 'mine' | 'team'
  group: DemoListGroup
  onGroup: (g: DemoListGroup) => void
  /** The caller's own demos waiting for a review. */
  reviewCount: number
  hrefFor: (id: string) => string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const item = (d: DemoSummary) => <Item key={d.id} demo={d} selected={d.id === selectedId} showOwner={scope === 'team'} href={hrefFor(d.id)} />
  const section = (label: string, list: DemoSummary[], needs = false) => list.length > 0 && (
    <>
      <p className={cn(GROUP_LABEL, needs && 'font-bold text-rose-700 dark:text-rose-400')}>{needs && <ClipboardCheck className="h-3 w-3" />}{label} · {list.length}</p>
      {list.map(item)}
    </>
  )
  const fold = (label: string, list: DemoSummary[]) => list.length > 0 && (
    <>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={cn(GROUP_LABEL, 'hover:text-gray-700 dark:hover:text-gray-200')}>
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}{label} · {list.length}
      </button>
      {open && list.map(item)}
    </>
  )

  let body: React.ReactNode
  if (group === 'review') {
    const waiting = groupDemosByStatus(demos.filter((d) => d.isOwner)).needs_review
    body = waiting.length > 0
      ? <>{section(t('demos.list.group_needs_review'), waiting, true)}<p className="px-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.review_hint')}</p></>
      : <p className="px-1 pt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.review_empty')}</p>
  } else if (group === 'date') {
    const g = groupDemosByDate(demos)
    body = <>{section(t('demos.list.group_today'), g.today)}{section(t('demos.list.group_week'), g.week)}{fold(t('demos.list.group_all'), g.all)}</>
  } else {
    const g = groupDemosByStatus(demos)
    body = <>{section(t('demos.list.group_upcoming'), g.upcoming)}{section(t('demos.list.group_needs_review'), g.needs_review, true)}{fold(t('demos.list.group_past'), g.past)}</>
  }

  const toggle = (g: DemoListGroup, Icon: typeof CalendarDays, label: string) => (
    <button type="button" onClick={() => onGroup(g)} aria-pressed={group === g} title={label} aria-label={label} className={cn(TOGGLE, group === g ? TOGGLE_ON : TOGGLE_OFF)}>
      <Icon className="h-3.5 w-3.5" />
    </button>
  )
  const reviewLabel = t('demos.list.by_review', { count: reviewCount })

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{t('demos.list.group_by')}</span>
        <span className="inline-flex gap-1">
          {toggle('date', CalendarDays, t('demos.list.by_date'))}
          {toggle('status', ListChecks, t('demos.list.by_status'))}
          {scope === 'mine' && (
            <button
              type="button" onClick={() => onGroup('review')} aria-pressed={group === 'review'} title={reviewLabel} aria-label={reviewLabel}
              className={cn(TOGGLE, reviewCount > 0
                ? cn('border-rose-600 bg-rose-600 font-bold text-white hover:bg-rose-700 dark:border-rose-500 dark:bg-rose-600', group === 'review' && 'ring-2 ring-rose-300 dark:ring-rose-800')
                : group === 'review' ? TOGGLE_ON : TOGGLE_OFF)}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />{reviewCount > 0 && <span>{reviewCount}</span>}
            </button>
          )}
        </span>
      </div>
      {demos.length === 0
        ? (
          <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed border-gray-300 px-3 py-6 text-center dark:border-gray-700">
            <Presentation className="h-6 w-6 text-indigo-500 dark:text-indigo-400" />
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t(scope === 'team' ? 'demos.list.empty_team' : 'demos.list.empty')}</p>
            {scope === 'mine' && <p className="text-xs text-gray-500 dark:text-gray-400">{t('demos.list.empty_hint')}</p>}
          </div>
        )
        : body}
    </div>
  )
}
