import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock, CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, ListChecks, MonitorPlay, Play, PlayCircle, Presentation, Undo2 } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { demoCardIsDone, demoCardStatus, demosInWeek, groupDemosByDate, groupDemosByStatus, lastDemoWeek, nextDemoWeek, runningDemos, type DemoMonthGroup, type DemoQuarterConfig } from '../../../shared/demoBoard.js'
import type { DemoSummary } from '../../../shared/demoRecord.js'
import { DemoStatusIcon, DemoStatusPill, DemoAutoEndedMark, DemoTemplateMark, SIDE_CARD_TONE, demoStatusEdge, formatDemoTime } from './demoUi.js'

// The left pane of the Demos page: the demos, grouped by date (Today, This
// week, then This, Next, Later, Last and Past quarters and No meeting time, each by month) or by status (Upcoming, Needs
// review, Reviewed), or only the ones waiting for a review. By date, only Today
// and This week start open; every later group starts folded. v1.633.0: arrows on This week
// swap it for a later week, one at a time. v1.550.0: demos
// being presented sit in their own In progress group at the top of every
// grouping, with Resume for their owner, and the In progress button lists only them.

export type DemoListGroup = 'date' | 'status' | 'review' | 'live'

const GROUP_LABEL = 'flex items-center gap-1 px-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const TOGGLE = 'inline-flex h-7 items-center justify-center gap-1 rounded-md border px-1.5 text-xs transition-colors'
const TOGGLE_OFF = 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
const TOGGLE_ON = 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
// The In progress button while a demo is being presented: filled with the theme color, like the run's own status.
const TOGGLE_LIVE = 'border-[var(--color-primary-light,#2563eb)] bg-[var(--color-primary-light,#2563eb)] font-bold text-[var(--color-primary-fg-light,#ffffff)] hover:opacity-90 dark:border-[var(--color-primary-dark,#3b82f6)] dark:bg-[var(--color-primary-dark,#3b82f6)] dark:text-[var(--color-primary-fg-dark,#ffffff)]'
const WEEK_LINK = 'inline-flex items-center gap-1 self-start rounded px-1 py-0.5 text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300'
const RESUME = 'absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-[var(--color-primary-light,#2563eb)] px-2 py-1 text-xs font-semibold text-[var(--color-primary-fg-light,#ffffff)] hover:opacity-90 dark:bg-[var(--color-primary-dark,#3b82f6)] dark:text-[var(--color-primary-fg-dark,#ffffff)]'

// Each card (v1.544.0): a left edge and an icon in its status color, a pill only where the status asks for something
// (Starting soon, In progress, Needs review, Abandoned), and demos that are done grayed out until hovered or opened.
function Item({ demo, selected, showOwner, href, resume = false }: { demo: DemoSummary; selected: boolean; showOwner: boolean; href: string; resume?: boolean }) {
  const { t, i18n } = useTranslation()
  const status = demoCardStatus(demo)
  // Resume goes back to the presenter view; only the owner presents, so only they get it.
  const canResume = resume && demo.isOwner
  const card = (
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
        <DemoStatusIcon status={status} /><span className="min-w-0 flex-1 break-words">{demo.title}</span><span className="mt-0.5 inline-flex items-center gap-1"><DemoAutoEndedMark demo={demo} /><DemoTemplateMark demo={demo} /></span>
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
  if (!canResume) return card
  return (
    <div className="relative">
      {card}
      <Link to={`/demos/${demo.id}/run`} className={RESUME} title={t('demos.run.resume_button_hint')}>
        <Play className="h-3 w-3" />{t('demos.list.resume')}
      </Link>
    </div>
  )
}

type Tone = 'plain' | 'live' | 'upcoming' | 'review' | 'reviewed'
const TONE: Record<Tone, { className: string; icon: typeof CalendarDays | null }> = {
  plain: { className: '', icon: null },
  live: { className: 'font-bold text-[var(--color-primary-light,#2563eb)] dark:text-[var(--color-primary-dark,#3b82f6)]', icon: PlayCircle },
  upcoming: { className: 'font-bold text-sky-700 dark:text-sky-300', icon: CalendarClock },
  review: { className: 'font-bold text-rose-700 dark:text-rose-400', icon: ClipboardCheck },
  reviewed: { className: 'font-bold text-emerald-700 dark:text-emerald-300', icon: CheckCircle2 },
}

export function DemoSideList({ demos, selectedId, scope, group, onGroup, reviewCount, hrefFor, fiscal, quarterLabel, nextQuarterLabel, previousQuarterLabel }: {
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
  nextQuarterLabel: string
  previousQuarterLabel: string
}) {
  const { t, i18n } = useTranslation()
  // Folds the reader has flipped from their starting state, by key.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set())
  // The week the This week section shows: 0 is this week, 1 the next.
  const [weeksAhead, setWeeksAhead] = useState(0)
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

  // Demos being presented now: listed once, in their own group, ahead of whatever grouping is picked.
  const running = runningDemos(demos)
  const runningIds = new Set(running.map((d) => d.id))
  const rest = running.length > 0 ? demos.filter((d) => !runningIds.has(d.id)) : demos
  const liveSection = running.length > 0 && (
    <>
      <p className={cn(GROUP_LABEL, TONE.live.className)}>{heading(t('demos.list.group_live'), running.length, 'live')}</p>
      {running.map((d) => <Item key={d.id} demo={d} selected={d.id === selectedId} showOwner={scope === 'team'} href={hrefFor(d.id)} resume />)}
    </>
  )

  // One week at a time: this week (without today's demos, which have their own section), or a later one. Later weeks
  // are a look ahead, so their demos stay listed under their quarter too.
  const weekSection = (list: DemoSummary[], thisWeek: DemoSummary[], hasToday: boolean) => {
    const now = new Date()
    const last = lastDemoWeek(list, now)
    if (thisWeek.length === 0 && last === 0) return null
    const ahead = Math.min(weeksAhead, last)
    const week = demosInWeek(list, ahead, now)
    const shown = ahead === 0 ? thisWeek : week.demos
    const upNext = shown.length === 0 ? nextDemoWeek(list, ahead, now) : null
    const lastDay = new Date(week.end)
    lastDay.setDate(lastDay.getDate() - 1)
    const day = new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' })
    const firstDay = new Date(week.start)
    // Over the year's end formatRange() adds both years, which the narrow column has no room for.
    const dates = firstDay.getFullYear() === lastDay.getFullYear() ? day.formatRange(firstDay, lastDay) : `${day.format(firstDay)} – ${day.format(lastDay)}`
    const label = ahead === 0 ? t('demos.list.group_week') : ahead === 1 ? t('demos.list.group_next_week') : t('demos.list.group_weeks_ahead', { weeks: ahead })
    // Kept focusable at either end, so the reason shows on hover and a keyboard user isn't thrown off the arrow.
    const arrow = (Icon: typeof ChevronLeft, name: string, to: number, off: boolean) => (
      <button
        type="button" onClick={() => { if (!off) setWeeksAhead(to) }} aria-disabled={off} title={name} aria-label={name}
        className={cn(TOGGLE, TOGGLE_OFF, 'w-7 px-0', off && 'cursor-not-allowed opacity-40')}
      >
        <Icon className="h-3.5 w-3.5" />
      </button>
    )
    return (
      <>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
          <p className={cn(GROUP_LABEL, 'pt-0')} aria-live="polite">{heading(label, shown.length, 'plain')}</p>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1">
            <span className="mr-1 whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">{dates}</span>
            {arrow(ChevronLeft, t(ahead === 0 ? 'demos.list.week_first' : 'demos.list.week_previous'), ahead - 1, ahead === 0)}
            {arrow(ChevronRight, t(ahead === last ? 'demos.list.week_last' : 'demos.list.week_next'), ahead + 1, ahead === last)}
          </span>
        </div>
        {shown.map(item)}
        {shown.length === 0 && (
          <div className="flex flex-col items-center gap-1 rounded-md border border-dashed border-gray-300 px-2 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
            {t(ahead === 0 && hasToday ? 'demos.list.week_empty_rest' : 'demos.list.week_empty')}
            {upNext !== null && (
              <button type="button" onClick={() => setWeeksAhead(upNext)} className={cn(WEEK_LINK, 'self-center')}>
                <ArrowRight className="h-3 w-3" />{t('demos.list.week_go', { date: day.format(new Date(demosInWeek(list, upNext, now).demos[0]?.scheduledStart ?? now)) })}
              </button>
            )}
          </div>
        )}
        {ahead > 0 && (
          <button type="button" onClick={() => setWeeksAhead(0)} className={WEEK_LINK}><Undo2 className="h-3 w-3" />{t('demos.list.week_back')}</button>
        )}
      </>
    )
  }

  let body: React.ReactNode
  if (group === 'live') {
    body = running.length > 0
      ? <>{liveSection}<p className="px-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.live_hint')}</p></>
      : <p className="px-1 pt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.live_empty')}</p>
  } else if (group === 'review') {
    const waiting = groupDemosByStatus(demos.filter((d) => d.isOwner)).needs_review
    body = waiting.length > 0
      ? <>{section(t('demos.list.group_needs_review'), waiting, 'review')}<p className="px-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.review_hint')}</p></>
      : <p className="px-1 pt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.list.review_empty')}</p>
  } else if (group === 'date') {
    const g = groupDemosByDate(rest, new Date(), fiscal)
    // A group folded by month: opening it shows its first month, the others stay folded.
    const months = (key: string, label: string, list: DemoMonthGroup<DemoSummary>[], monthLabel: (month: string) => string = (month) => month) =>
      fold(key, label, list.reduce((n, m) => n + m.demos.length, 0), false, () => list.map((m, i) => (
        <Fragment key={m.monthStart}>
          {fold(`${key}-${m.monthStart}`, monthLabel(new Date(m.monthStart).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' })), m.demos.length, i === 0, () => m.demos.map(item), 'plain', true)}
        </Fragment>
      )))
    body = (
      <>
        {liveSection}
        {section(t('demos.list.group_today'), g.today)}
        {weekSection(rest, g.week, g.today.length > 0)}
        {months('quarter', t('demos.list.group_quarter', { quarter: quarterLabel }), g.quarter)}
        {months('next', t('demos.list.group_next_quarter', { quarter: nextQuarterLabel }), g.next)}
        {months('later', t('demos.list.group_later'), g.later)}
        {months('previous', t('demos.list.group_prev_quarter', { quarter: previousQuarterLabel }), g.previous)}
        {months('past', t('demos.list.group_past_quarters'), g.past)}
        {months('no-time', t('demos.no_time'), g.noTime, (month) => t('demos.list.month_created', { month }))}
      </>
    )
  } else {
    const g = groupDemosByStatus(rest)
    body = (
      <>
        {liveSection}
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
  const liveLabel = t('demos.list.by_live', { count: running.length })

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{t('demos.list.group_by')}</span>
        <span className="inline-flex gap-1">
          {toggle('date', CalendarDays, t('demos.list.by_date'))}
          {toggle('status', ListChecks, t('demos.list.by_status'))}
          <button
            type="button" onClick={() => onGroup('live')} aria-pressed={group === 'live'} title={liveLabel} aria-label={liveLabel}
            className={cn(TOGGLE, running.length > 0
              ? cn(TOGGLE_LIVE, group === 'live' && 'ring-2 ring-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_40%,white)] dark:ring-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_45%,#1f2937)]')
              : group === 'live' ? TOGGLE_ON : TOGGLE_OFF)}
          >
            <PlayCircle className="h-3.5 w-3.5" />{running.length > 0 && <span>{running.length}</span>}
          </button>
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
          <div className="flex w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-gray-300 px-4 py-12 text-center dark:border-gray-700">
            <Presentation className="h-8 w-8 text-indigo-500 dark:text-indigo-400" />
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t(scope === 'team' ? 'demos.list.empty_team' : 'demos.list.empty')}</p>
            {scope === 'mine' && <p className="max-w-md text-xs text-gray-500 dark:text-gray-400">{t('demos.list.empty_hint')}</p>}
          </div>
        )
        : body}
    </div>
  )
}
