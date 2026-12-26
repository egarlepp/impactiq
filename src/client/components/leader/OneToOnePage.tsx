import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlarmClock, ArrowRight, Briefcase, CalendarClock, CalendarRange, CheckCircle2, ClipboardCheck, Clock, Gauge, GraduationCap, Hourglass,
  Lightbulb, Lock, MessageCircleQuestion, Moon, Palmtree, Presentation, ThumbsUp, TrendingUp, User, UserRoundCheck, UserRoundSearch,
  type LucideIcon,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { api, localizeError } from '../../lib/api.js'
import type { DashboardTab } from '../../lib/dashboardTabs.js'
import { cn } from '../../lib/utils.js'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { daysBetween, followThroughStatus, sortFollowThrough, type FollowThroughItem } from '../../../shared/demoFollowThrough.js'
import {
  ONE_TO_ONE_DEFAULT_RANGE, ONE_TO_ONE_RANGES, isOverTarget, mixOver, startHere, timeOffSpans,
  type OneToOneArea, type OneToOneDeal, type OneToOnePageData, type OneToOnePerson, type OneToOnePoint, type OneToOneWeek,
} from '../../../shared/oneToOne.js'
import { ONE_TO_ONE_MIN_WORK } from '../../../shared/skillGaps.js'
import { SingleSelect } from '../ui/single-select.js'
import { Spinner } from '../ui/spinner.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { DashboardEmptyState } from './DashboardEmptyState.js'
import { DashCard, DASH_TABLE, DASH_TABLE_WRAP, DASH_THEAD, DASH_TR, SortTh, useSort } from './dashboardUi.js'
import { Skill } from './OneToOnePrepDrawer.js'

// 1:1 Prep page (v1.628.0, src/shared/oneToOne.ts): one person's workload,
// deals, demos and skills on one page, with what to raise first on top. The
// server answers only a leader of the person's own team or an App Admin.

interface Props {
  teamId: string
  /** Opens a full dashboard with this person picked. */
  onOpenDashboard: (tab: DashboardTab, personId: string) => void
  /** Whether the reader has that dashboard at all. */
  canOpenDashboard: (tab: DashboardTab) => boolean
}

const MUTED = 'text-xs text-gray-500 dark:text-gray-400'
const PILL = 'inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'
const AMBER = 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
const GREEN = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
const LINK = 'inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400'
const FOOT = 'mt-4 border-t border-gray-100 pt-3 dark:border-gray-800'
const DEALS_SHOWN = 6
const DEMO_ITEMS_SHOWN = 6

const AREA_ICON: Record<OneToOneArea, LucideIcon> = { workload: Gauge, deals: Briefcase, demos: Presentation, skills: GraduationCap }

export function OneToOnePage({ teamId, onOpenDashboard, canOpenDashboard }: Props) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [people, setPeople] = useState<OneToOnePerson[] | null>(null)
  const [data, setData] = useState<OneToOnePageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [range, setRange] = useState<number>(ONE_TO_ONE_DEFAULT_RANGE)

  useEffect(() => {
    let stale = false
    setPeople(null)
    setError(null)
    void api.get<OneToOnePerson[]>(`/api/dashboards/one-to-one/people?${new URLSearchParams({ teamId }).toString()}`).then((res) => {
      if (stale) return
      setPeople(res.data ?? [])
      if (res.error) setError(localizeError(res.error))
    })
    return () => { stale = true }
  }, [teamId])

  // The person is in the URL, so the page can be bookmarked and Back keeps them.
  const asked = params.get('person')
  const personId = people?.some((p) => p.id === asked) ? asked : null
  useEffect(() => {
    let stale = false
    setData(null)
    if (!personId) return
    setError(null)
    void api.get<OneToOnePageData>(`/api/dashboards/one-to-one?${new URLSearchParams({ teamId, userId: personId }).toString()}`).then((res) => {
      if (stale) return
      setData(res.data ?? null)
      setError(res.data ? null : localizeError(res.error ?? 'errors.network'))
    })
    return () => { stale = true }
  }, [teamId, personId])

  function pick(id: string) {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('person', id)
      return next
    }, { replace: true })
  }

  const full = (tab: DashboardTab, labelKey: string) => (personId && canOpenDashboard(tab)
    ? <FullDashboard labelKey={labelKey} onClick={() => onOpenDashboard(tab, personId)} />
    : null)

  if (!people) return <div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div>
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.one_to_one_page.description')}</p>
      <p className="flex items-start gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />{t('leader.one_to_one_page.note')}
      </p>
      {people.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <SingleSelect
            label={t('leader.one_to_one_page.person')}
            labelIcon={User}
            value={personId ?? ''}
            placeholder={t('leader.one_to_one_page.person_pick')}
            onChange={pick}
            options={people.map((p) => ({ value: p.id, label: p.name, icon: User }))}
          />
          <SingleSelect
            label={t('leader.one_to_one_page.workload_range')}
            labelIcon={CalendarRange}
            value={String(range)}
            onChange={(v) => setRange(Number(v))}
            options={ONE_TO_ONE_RANGES.map((n) => ({ value: String(n), label: t('leader.one_to_one_page.range_weeks', { count: n }) }))}
          />
        </div>
      )}
      {error && <DashboardEmptyState reason="custom" message={error} />}
      {!error && !personId && (
        <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-gray-300 px-4 py-12 text-center dark:border-gray-700">
          <UserRoundSearch className="h-7 w-7 text-gray-400 dark:text-gray-500" />
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t(people.length > 0 ? 'leader.one_to_one_page.pick_title' : 'leader.one_to_one_page.nobody_title')}</p>
          <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{t(people.length > 0 ? 'leader.one_to_one_page.pick_hint' : 'leader.one_to_one_page.nobody_hint')}</p>
        </div>
      )}
      {!error && personId && !data && <div className="flex justify-center py-12"><Spinner className="h-5 w-5" /></div>}
      {!error && data && (
        <>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-gray-100"><UserRoundCheck className="h-5 w-5" />{data.person.name}</h2>
          <StartHereCard data={data} />
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <div className="grid min-w-0 grid-cols-1 gap-4">
              <WorkloadCard data={data} range={range} footer={full('capacityTrend', 'leader.capacity_trend.title')} />
              <DealsCard deals={data.deals} footer={full('burn', 'leader.burn.title')} />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-4">
              {data.demos && <DemosCard demos={data.demos} footer={full('demoFollowThrough', 'leader.demo_follow_through.title')} />}
              {data.skills && <SkillsCard prep={data.skills.prep} footer={full('aiAssessments', 'leader.ai_assessments.title')} />}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function FullDashboard({ labelKey, onClick }: { labelKey: string; onClick: () => void }) {
  const { t } = useTranslation()
  return <div className={FOOT}><button type="button" onClick={onClick} className={LINK}><ArrowRight className="h-4 w-4" />{t(labelKey, { context: useCrmLabelContext() })}</button></div>
}

/** The reader's own day: a follow-up's due date is a day, not a time. */
const todayKey = (): string => format(new Date(), 'yyyy-MM-dd')

function useDay(): (d: Date) => string {
  const { i18n } = useTranslation()
  return (d) => d.toLocaleDateString(i18n.language, { month: 'short', day: 'numeric' })
}

// ---- Start Here -------------------------------------------------------------

function StartHereCard({ data }: { data: OneToOnePageData }) {
  const { t } = useTranslation()
  const start = startHere(data, todayKey())
  const text = (p: OneToOnePoint): string => {
    if (p.kind === 'quiet_deal') {
      const main = t('leader.one_to_one_page.point.quiet_deal', { count: p.count, name: p.name, hours: p.hours })
      return p.more > 0 ? `${main} ${t('leader.one_to_one_page.point.quiet_more', { count: p.more })}` : main
    }
    if (p.kind === 'overdue_follow_ups') {
      return t('leader.one_to_one_page.point.overdue_follow_ups', { count: p.count, oldest: t('leader.demo_follow_through.status_overdue', { count: p.days }) })
    }
    if (p.kind === 'praise_skill') return t(`leader.one_to_one_page.point.praise_skill_${p.improving ? 'better' : 'steady'}`, { name: p.name })
    return t(`leader.one_to_one_page.point.${p.kind}`, { ...p })
  }
  const row = (p: OneToOnePoint, good: boolean) => {
    const Icon = good ? ThumbsUp : AREA_ICON[p.area]
    return (
      <li key={p.kind} className="flex flex-col gap-1.5 border-t border-gray-100 py-2.5 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:gap-3 dark:border-gray-800">
        <span className={cn(PILL, 'sm:min-w-28', good ? GREEN : AMBER)}><Icon className="h-3 w-3 shrink-0" />{t(`leader.one_to_one_page.area.${p.area}`)}</span>
        <span className="min-w-0 break-words text-sm text-gray-800 dark:text-gray-100">{text(p)}</span>
      </li>
    )
  }
  return (
    <DashCard title={t('leader.one_to_one_page.start')} icon={MessageCircleQuestion}>
      <ul>
        {start.raise.map((p) => row(p, false))}
        {start.raise.length === 0 && (
          <li className="flex items-start gap-2 border-t border-gray-100 py-2.5 text-sm text-gray-800 first:border-t-0 first:pt-0 last:pb-0 dark:border-gray-800 dark:text-gray-100">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />{t('leader.one_to_one_page.all_clear')}
          </li>
        )}
        {start.praise && row(start.praise, true)}
      </ul>
    </DashCard>
  )
}

// ---- Workload ---------------------------------------------------------------

function WorkloadCard({ data, range, footer }: { data: OneToOnePageData; range: number; footer: ReactNode }) {
  const { t } = useTranslation()
  const day = useDay()
  const weeks = data.weeks.slice(-range)
  const now = weeks[weeks.length - 1]!
  const mix = useMemo(() => mixOver(data.types, weeks), [data, range])
  const top = mix[0]?.hours ?? 0
  const spans = timeOffSpans(data.timeOff)
  const span = (s: { from: string; to: string }): string => (s.from === s.to ? day(parseISO(s.from)) : t('leader.one_to_one_page.span', { from: day(parseISO(s.from)), to: day(parseISO(s.to)) }))
  return (
    <DashCard title={t('leader.one_to_one_page.area.workload')} icon={Gauge} sub={t('leader.one_to_one_page.this_week', { hours: now.hours, target: now.target })}>
      <HoursChart weeks={weeks} />
      <p className={cn(MUTED, 'mt-2')}>{t('leader.one_to_one_page.chart_legend')}</p>
      {mix.length > 0 && (
        <ul className="mt-4 space-y-2">
          {mix.map((m) => (
            <li key={m.name} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-1.5 text-gray-700 dark:text-gray-200">
                {m.icon && <DynamicIcon name={m.icon} className="h-3.5 w-3.5 shrink-0" style={{ color: m.color ?? undefined }} />}
                <span className="truncate" title={m.name}>{m.name}</span>
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                <span className="block h-full rounded-full bg-indigo-500 dark:bg-indigo-400" style={{ width: `${top > 0 ? (m.hours / top) * 100 : 0}%` }} />
              </span>
              <span className="min-w-16 whitespace-nowrap text-right tabular-nums text-gray-600 dark:text-gray-300">{t('leader.one_to_one_page.hours', { hours: m.hours })}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={cn(MUTED, 'mt-4 flex items-start gap-1.5')}>
        <Palmtree className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {spans.length > 0 ? t('leader.one_to_one_page.time_off', { days: spans.slice(0, 3).map(span).join(', ') }) : t('leader.one_to_one_page.time_off_none')}
      </p>
      {footer}
    </DashCard>
  )
}

/** Logged hours a week as bars, with that week's own target as a line across each. */
function HoursChart({ weeks }: { weeks: OneToOneWeek[] }) {
  const { t } = useTranslation()
  const day = useDay()
  const max = Math.max(1, ...weeks.map((w) => Math.max(w.hours, w.target))) * 1.05
  const label = (w: OneToOneWeek): string => t('leader.one_to_one_page.bar', { week: day(parseISO(w.week)), hours: w.hours, target: w.target })
  return (
    <div>
      <div className="flex h-28 items-end gap-1" role="img" aria-label={weeks.map(label).join('; ')}>
        {weeks.map((w, i) => (
          <div key={w.week} title={label(w)} className="relative h-full min-w-0 flex-1">
            <div
              className={cn('absolute inset-x-0 bottom-0 rounded-t', isOverTarget(w) ? 'bg-amber-500 dark:bg-amber-500' : 'bg-indigo-500 dark:bg-indigo-400', i === weeks.length - 1 && 'opacity-50')}
              style={{ height: `${(w.hours / max) * 100}%` }}
            />
            <div className="absolute -inset-x-0.5 border-t-2 border-dashed border-gray-500 dark:border-gray-300" style={{ bottom: `${(w.target / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className={cn(MUTED, 'mt-1 flex justify-between')}>
        <span>{day(parseISO(weeks[0]!.week))}</span>
        <span>{t('leader.one_to_one_page.this_week_short')}</span>
      </div>
    </div>
  )
}

// ---- Deals ------------------------------------------------------------------

function DealsCard({ deals, footer }: { deals: OneToOneDeal[]; footer: ReactNode }) {
  const { t } = useTranslation()
  const day = useDay()
  const [all, setAll] = useState(false)
  const sort = useSort(deals, { deal: (d) => d.name, stage: (d) => d.stage, hours: (d) => d.hours, last: (d) => d.lastActivity })
  const shown = all ? sort.sorted : sort.sorted.slice(0, DEALS_SHOWN)
  return (
    <DashCard title={t('leader.one_to_one_page.area.deals')} icon={Briefcase} sub={t('leader.one_to_one_page.deals_sub')}>
      {deals.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">{t('leader.one_to_one_page.deals_none')}</p> : (
        <div className={DASH_TABLE_WRAP}>
          <table className={DASH_TABLE}>
            <thead className={DASH_THEAD}>
              <tr>
                <SortTh colKey="deal" sort={sort} label={t('leader.one_to_one_page.col_deal')} />
                <SortTh colKey="stage" sort={sort} label={t('leader.one_to_one_page.col_stage')} />
                <SortTh colKey="hours" sort={sort} align="right" label={t('leader.one_to_one_page.col_hours')} />
                <SortTh colKey="last" sort={sort} label={t('leader.one_to_one_page.col_last')} className="whitespace-nowrap" />
              </tr>
            </thead>
            <tbody>
              {shown.map((d, i) => (
                <tr key={`${d.name}-${i}`} className={cn(DASH_TR, 'align-top')}>
                  <td className="px-3 py-2">
                    <p className="font-medium text-gray-900 dark:text-gray-100">{d.name}</p>
                    {d.account && <p className={MUTED}>{d.account}</p>}
                  </td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{d.stage ?? '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-700 dark:text-gray-200">{d.hours}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-gray-600 dark:text-gray-300">
                    {day(new Date(d.lastActivity))}
                    {d.quietDays !== null && <span className={cn(PILL, AMBER, 'mt-1 flex')}><Moon className="h-3 w-3 shrink-0" />{t('leader.one_to_one_page.quiet', { count: d.quietDays })}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {deals.length > DEALS_SHOWN && <ShowAll all={all} count={deals.length} onToggle={() => setAll((v) => !v)} />}
      {footer}
    </DashCard>
  )
}

function ShowAll({ all, count, onToggle }: { all: boolean; count: number; onToggle: () => void }) {
  const { t } = useTranslation()
  return <button type="button" aria-expanded={all} onClick={onToggle} className={cn(LINK, 'mt-2')}><ArrowRight className={cn('h-4 w-4 transition-transform', all ? '-rotate-90' : 'rotate-90')} />{all ? t('leader.one_to_one_page.show_fewer') : t('leader.one_to_one_page.show_all', { count })}</button>
}

// ---- Demos ------------------------------------------------------------------

function DemosCard({ demos, footer }: { demos: NonNullable<OneToOnePageData['demos']>; footer: ReactNode }) {
  const { t, i18n } = useTranslation()
  const { user } = useCurrentUser()
  const canOpen = hasPermission(user, 'demos')
  const [all, setAll] = useState(false)
  const today = todayKey()
  const items = sortFollowThrough(demos.items, today)
  const when = (item: FollowThroughItem): { Icon: LucideIcon; text: string; cls: string } => {
    const status = followThroughStatus(item, today)
    if (status === 'overdue') return { Icon: AlarmClock, cls: 'text-rose-700 dark:text-rose-300', text: t('leader.demo_follow_through.status_overdue', { count: daysBetween(item.due!, today) }) }
    if (status === 'needs_review') return { Icon: ClipboardCheck, cls: 'text-violet-700 dark:text-violet-300', text: t('leader.demo_follow_through.status_needs_review') }
    if (status === 'no_date') return { Icon: Clock, cls: 'text-gray-500 dark:text-gray-400', text: t('leader.demo_follow_through.status_no_date') }
    const left = daysBetween(today, item.due!)
    return { Icon: CalendarClock, cls: 'text-amber-700 dark:text-amber-300', text: left === 0 ? t('leader.demo_follow_through.status_due_today') : t('leader.demo_follow_through.status_due_soon', { count: left }) }
  }
  const title = (id: string, name: string) => (canOpen ? <Link to={`/demos/${id}`} className="text-blue-600 hover:underline dark:text-blue-400">{name}</Link> : name)
  return (
    <DashCard
      title={t('leader.one_to_one_page.area.demos')}
      icon={Presentation}
      sub={demos.followUps.total > 0 ? t('leader.one_to_one_page.follow_ups_done', { done: demos.followUps.done, total: demos.followUps.total }) : undefined}
    >
      <ul>
        <DemoLine icon={CalendarRange} cls="text-gray-500 dark:text-gray-400" title={t(demos.next ? 'leader.one_to_one_page.next_demo' : 'leader.one_to_one_page.next_none')}>
          {demos.next && <>{title(demos.next.demoId, demos.next.title)}, {new Date(demos.next.at).toLocaleString(i18n.language, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</>}
        </DemoLine>
        {(all ? items : items.slice(0, DEMO_ITEMS_SHOWN)).map((item, i) => {
          const w = when(item)
          return (
            <DemoLine key={`${item.demoId}-${i}`} icon={w.Icon} cls={w.cls} title={item.text ?? t('leader.demo_follow_through.item_needs_review')}>
              <span className={w.cls}>{w.text}</span>, {title(item.demoId, item.demoTitle)}
            </DemoLine>
          )
        })}
        {items.length === 0 && <DemoLine icon={CheckCircle2} cls="text-emerald-600 dark:text-emerald-400" title={t('leader.one_to_one_page.demos_clear')} />}
      </ul>
      {items.length > DEMO_ITEMS_SHOWN && <ShowAll all={all} count={items.length} onToggle={() => setAll((v) => !v)} />}
      {footer}
    </DashCard>
  )
}

function DemoLine({ icon: Icon, cls, title, children }: { icon: LucideIcon; cls: string; title: string; children?: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 border-t border-gray-100 py-2.5 first:border-t-0 first:pt-0 last:pb-0 dark:border-gray-800">
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', cls)} />
      <div className="min-w-0 break-words">
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{title}</p>
        {children && <p className={MUTED}>{children}</p>}
      </div>
    </li>
  )
}

// ---- Skills -----------------------------------------------------------------

function SkillsCard({ prep, footer }: { prep: NonNullable<OneToOnePageData['skills']>['prep']; footer: ReactNode }) {
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const sources = [
    prep && prep.calls > 0 ? t('skills.calls', { count: prep.calls }) : null,
    prep && prep.demos > 0 ? t('skills.demos', { count: prep.demos }) : null,
  ].filter(Boolean).join(', ')
  const heading = 'mb-2 flex items-center gap-1.5 text-sm font-semibold text-gray-700 dark:text-gray-200'
  return (
    <DashCard title={t('leader.one_to_one_page.area.skills')} icon={GraduationCap} sub={prep?.enough ? t('leader.one_to_one.from', { sources }) : undefined}>
      {!prep?.enough ? (
        <div className="flex flex-col items-center gap-1 py-4 text-center">
          <Hourglass className="h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t(prep ? 'leader.one_to_one.few_title' : 'leader.one_to_one_page.skills_none')}</p>
          <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">
            {prep ? t('leader.one_to_one.few_hint', { sources, min: ONE_TO_ONE_MIN_WORK }) : t('leader.one_to_one_page.skills_none_hint')}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <section>
            <h4 className={heading}><ThumbsUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />{t('leader.one_to_one.praise')}</h4>
            {prep.praise.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">{t('leader.one_to_one.praise_none')}</p> : (
              <ul>
                {prep.praise.map((s) => (
                  <Skill key={s.key} skill={s}>
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                      {s.improving ? <TrendingUp className="h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                      {t(s.improving ? 'leader.one_to_one.improving' : 'leader.one_to_one.steady')}
                    </p>
                  </Skill>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h4 className={heading}><Lightbulb className="h-4 w-4 text-amber-600 dark:text-amber-400" />{t('leader.one_to_one.work_on')}</h4>
            {prep.workOn.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">{t('leader.one_to_one.work_on_none')}</p> : (
              <ul>
                {prep.workOn.map((s) => (
                  <Skill key={s.key} skill={s}>
                    {(s.tip ?? s.why) && <p className="mt-1.5 break-words text-sm text-gray-600 dark:text-gray-300">{s.tip ?? t('leader.one_to_one.why', { why: s.why })}</p>}
                  </Skill>
                ))}
              </ul>
            )}
          </section>
          <p className={MUTED}>{t('leader.one_to_one.legend')}</p>
        </div>
      )}
      {prep?.latestDemoId && hasPermission(user, 'demos') && (
        <Link to={`/demos/${prep.latestDemoId}?tab=coaching`} className={cn(LINK, 'mt-3')}><GraduationCap className="h-4 w-4" />{t('leader.one_to_one.open_demo')}</Link>
      )}
      {footer}
    </DashCard>
  )
}
