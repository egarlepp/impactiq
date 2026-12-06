import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CalendarClock, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, ListChecks, MonitorPlay, Presentation } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { demoCardIsDone, demoCardStatus, groupDemosByDate, groupDemosByStatus, type DemoQuarterConfig } from '../../../shared/demoBoard.js'
import type { DemoSummary } from '../../../shared/demoRecord.js'
import { DemoStatusIcon, DemoStatusPill, DemoTemplateMark, SIDE_CARD_TONE, demoStatusEdge, formatDemoTime } from './demoUi.js'

// The left pane of the Demos page: the demos, grouped by date (Today, This
// week, This quarter month by month, Last quarter, Other) or by status (Upcoming, Needs
// review, Reviewed), or only the ones waiting for a review.

export type DemoListGroup = 'date' | 'status' | 'review'

const GROUP_LABEL = 'flex items-center gap-1 px-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const TOGGLE = 'inline-flex h-7 items-center justify-center gap-1 rounded-md border px-1.5 text-xs transition-colors'
const TOGGLE_OFF = 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
const TOGGLE_ON = 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'

// Each card (v1.544.0): a left edge and an icon in its status color, a pill only where the status asks for something
// (Starting soon, In progress, Needs review, Abandoned), and demos that are done grayed out until hovered or opened.
function Item({ demo, selected, showOwner, href }: { demo: DemoSummary; selected: boolean; showOwner: boolean; href: string }) {
  const { t, i18n } = useTranslation()
  const status = demoCardStatus(demo)
  return (
    <Link
      to={href}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'flex flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition',
        selected
          ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/40'
          : SIDE_CARD_TONE + ' hover:border-indigo-300 dark:hover:border-indigo-800',
        demoStatusEdge(status),
        demoCardIsDone(status) && !selected && 'opacity-60 hover:opacity-100 focus-visible:opacity-100',
      )}
    >
      <span className="flex items-start gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
        <DemoStatusIcon status={status} /><span className="min-w-0 flex-1 break-words">{demo.title}</span><span className="mt-0.5"><DemoTemplateMark demo={demo} /></span>
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        {demo.subtypeName && (
          <span className="inline-flex min-w-0 items-center gap-1 font-medium text-gray-700 dark:text-gray-300" title={`${t('demos.form.field_subtype')}: ${demo.subtypeName}`}>
            <MonitorPlay className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="truncate">{demo.subtypeName}</span>
          </span>
        )}
        {demo.subtypeName && <span aria-hidden="true">·</span>}
        <span className="shrink-0 whitespace-nowrap">{demo.scheduledStart ? formatDemoTime(demo.scheduledStart, i18n.language) : t('demos.no_time')}</span>
        {showOwner && !demo.isOwner && <span className="min-w-0 truncate">· {demo.ownerName}</span>}
      </span>
      <span className="empty:hidden"><DemoStatusPill demo={demo} inList /></span>
    </Link>
  )
}

type Tone = 'plain' | 'upcoming' | 'review' | 'reviewed'
const TONE: Record<Tone, { className: string; icon: typeof CalendarDays | null }> = {
  plain: { className: '', icon: null },
  upcoming: { className: 'font-bold text-sky-700 dark:text-sky-300', icon: CalendarClock },
  review: { className: 'font-bold text-rose-700 dark:text-rose-400', icon: ClipboardCheck },
  reviewed: { className: 'font-bold text-emerald-700 dark:text-emerald-300', icon: CheckCircle2 },
}

export function DemoSideList({ demos, selectedId, scope, group, onGroup, reviewCount, hrefFor, fiscal, quarterLabel, previousQuarterLabel }: {
  demos: DemoSummary[]
  selectedId: string | null
  scope: 'mine' | 'team'
  group: DemoListGroup
  onGroup: (g: DemoListGroup) => void
  /** The caller's own demos waiting for a review. */
  reviewCount: number
  hrefFor: (id: string) => string
  /** The app's fiscal calendar, which decides what "this quarter" is. */
  fiscal: DemoQuarterConfig
  quarterLabel: string
  previousQuarterLabel: string
}) {
  const { t, i18n } = useTranslation()
  // Folds the reader has flipped from their starting state, by key.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set())
  const isOpen = (key: string, startsOpen: boolean) => flipped.has(key) !== startsOpen
  const flip = (key: string) => setFlipped((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const item = (d: DemoSummary) => <Item key={d.id} demo={d} selected={d.id === selectedId} showOwner={scope === 'team'} href={hrefFor(d.id)} />
  const heading = (label: string, count: number, tone: Tone) => {
    const Icon = TONE[tone].icon
    return <>{Icon && <Icon className="h-3 w-3" />}{label} · {count}</>
  }
  const section = (label: string, list: DemoSummary[], tone: Tone = 'plain') => list.length > 0 && (
    <>
      <p className={cn(GROUP_LABEL, TONE[tone].className)}>{heading(label, list.length, tone)}</p>
      {list.map(item)}
    </>
  )
  const fold = (key: string, label: string, count: number, startsOpen: boolean, children: () => React.ReactNode, tone: Tone = 'plain', nested = false) => {
    if (count === 0) return null
    const open = isOpen(key, startsOpen)
    return (
      <>
        <button
          type="button" onClick={() => flip(key)} aria-expanded={open}
          className={cn(GROUP_LABEL, 'text-left hover:text-gray-700 dark:hover:text-gray-200', TONE[tone].className, nested && 'pl-4 pt-1 normal-case tracking-normal')}
        >
          {open ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}{heading(label, count, tone)}
        </button>
        {open && children()}
      </>
    )
  }

  let body: React.ReactNode
  if (group === 'review') {
    const waiting = groupDemosByStatus(demos.filter((d) => d.isOwner)).needs_review
    body = waiting.length > 0
      ? <>{section(t('demos.list.group_needs_review'), waiting, 'review')}<p className="px-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.review_hint')}</p></>
      : <p className="px-1 pt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.review_empty')}</p>
  } else if (group === 'date') {
    const now = new Date()
    const g = groupDemosByDate(demos, now, fiscal)
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
    const inQuarter = g.quarter.reduce((n, m) => n + m.demos.length, 0)
    body = (
      <>
        {section(t('demos.list.group_today'), g.today)}
        {section(t('demos.list.group_week'), g.week)}
        {fold('quarter', t('demos.list.group_quarter', { quarter: quarterLabel }), inQuarter, true, () => g.quarter.map((m) => (
          <Fragment key={m.monthStart}>
            {fold(`month-${m.monthStart}`, new Date(m.monthStart).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' }), m.demos.length, m.monthStart === thisMonth, () => m.demos.map(item), 'plain', true)}
          </Fragment>
        )))}
        {fold('previous', t('demos.list.group_prev_quarter', { quarter: previousQuarterLabel }), g.previous.length, false, () => g.previous.map(item))}
        {fold('other', t('demos.list.group_other'), g.other.length, false, () => g.other.map(item))}
      </>
    )
  } else {
    const g = groupDemosByStatus(demos)
    body = (
      <>
        {section(t('demos.list.group_upcoming'), g.upcoming, 'upcoming')}
        {section(t('demos.list.group_needs_review'), g.needs_review, 'review')}
        {fold('reviewed', t('demos.list.group_past'), g.past.length, false, () => g.past.map(item), 'reviewed')}
      </>
    )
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
