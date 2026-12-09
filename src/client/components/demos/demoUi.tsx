import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarClock, CalendarX2, CheckCircle2, ClipboardCheck, LayoutTemplate, UserX, Package, PauseCircle, PlayCircle, Radio, TimerOff, XCircle } from 'lucide-react'
import { DynamicIcon, getIconComponent } from '../ui/icon-picker.js'
import { type DemoProductRef, type DemoSummary } from '../../../shared/demoRecord.js'
import { demoCardStatus, demoLiveState, type DemoCardStatus } from '../../../shared/demoBoard.js'
import { reviewPickText, type DemoDisposition, type DemoReviewPick } from '../../../shared/demoReview.js'
import { ReviewChoiceGlyph } from './ReviewChoiceGlyph.js'
import { DEMO_AUTO_END_OVERRUN_HOURS, DEMO_AUTO_END_PAUSE_HOURS, formatRunClock } from '../../../shared/demoRun.js'

// Small pieces shared by the Demos page's list, form and run sheet.

/** The side columns of the Demos page (v1.505.0): a light gray, so the white middle pane stands out. */
export const SIDE_CARD_TONE = 'border-gray-300 bg-gray-200/70 dark:border-gray-700/70 dark:bg-gray-800/40'
export const CARD = 'rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800'
export const PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium'
export const MUTED_PILL = `${PILL} border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300`
export const INFO_PILL = `${PILL} border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300`
export const WARN_PILL = `${PILL} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
export const OK_PILL = `${PILL} border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300`
export const REVIEW_PILL = `${PILL} border-rose-200 bg-rose-50 font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300`
export const ERROR_BOX = 'flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'

/** A product's own icon in its color, or the generic product icon. */
export function ProductIcon({ product, className = 'h-3 w-3' }: { product: Pick<DemoProductRef, 'icon' | 'iconColor'>; className?: string }) {
  if (!getIconComponent(product.icon)) return <Package className={className} />
  return <DynamicIcon name={product.icon} className={className} style={product.iconColor ? { color: product.iconColor } : undefined} />
}

export function ProductPill({ product }: { product: DemoProductRef }) {
  return <span className={MUTED_PILL}><ProductIcon product={product} />{product.name}</span>
}

/** A meeting time in the reader's own language and timezone. */
export function formatDemoTime(iso: string, language: string): string {
  return new Date(iso).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })
}

/** An ISO time as the value of a datetime-local input, and back. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** The day (yyyy-MM-dd, the reader's own) an activity starts on, for the weekly view's deep link. */
export function localDay(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** A local day (yyyy-MM-dd) in the reader's language. */
export function formatDemoDay(day: string, language: string): string {
  const [y, m, d] = day.split('-').map(Number)
  if (!y || !m || !d) return day
  return new Date(y, m - 1, d).toLocaleDateString(language, { dateStyle: 'medium' })
}

type DemoStatusInput = Pick<DemoSummary, 'status' | 'scheduledStart' | 'meetingMinutes'> & Partial<Pick<DemoSummary, 'runStartedAt' | 'runEndedAt' | 'runPausedAt' | 'runPausedSeconds' | 'disposition' | 'assessment' | 'sentiment'>>

// The theme's own color (Admin → Themes), as the Plan a Demo deal bar uses it.
const THEME_TEXT = 'text-[var(--color-primary-light,#2563eb)] dark:text-[var(--color-primary-dark,#3b82f6)]'
const THEME_SOFT = 'bg-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_14%,transparent)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_22%,transparent)]'
const THEME_EDGE = 'border-l-[var(--color-primary-light,#2563eb)] dark:border-l-[var(--color-primary-dark,#3b82f6)]'

/**
 * How each status looks (v1.544.0): its icon, the pill, the icon's soft circle and the card's left edge. Demos still
 * to come take the theme color, a demo waiting for its review rose, a reviewed one green, an abandoned one gray.
 */
const LOOK: Record<DemoCardStatus, { Icon: typeof CalendarClock; label: string; pill: string; tone: string; edge: string }> = {
  planned: { Icon: CalendarClock, label: 'demos.status.planned', pill: INFO_PILL, tone: `${THEME_TEXT} ${THEME_SOFT}`, edge: THEME_EDGE },
  soon: { Icon: PlayCircle, label: 'demos.status.starting_soon', pill: WARN_PILL, tone: `${THEME_TEXT} ${THEME_SOFT}`, edge: THEME_EDGE },
  running: { Icon: PlayCircle, label: 'demos.status.in_progress', pill: INFO_PILL, tone: `${THEME_TEXT} ${THEME_SOFT}`, edge: THEME_EDGE },
  review: { Icon: ClipboardCheck, label: 'demos.status.needs_review', pill: REVIEW_PILL, tone: 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400', edge: 'border-l-rose-500 dark:border-l-rose-400' },
  reviewed: { Icon: CheckCircle2, label: 'demos.status.reviewed', pill: OK_PILL, tone: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400', edge: 'border-l-emerald-500 dark:border-l-emerald-400' },
  abandoned: { Icon: XCircle, label: 'demos.status.abandoned', pill: MUTED_PILL, tone: 'bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-400', edge: 'border-l-gray-400 dark:border-l-gray-500' },
}

/** How each disposition reads (v1.582.0): Completed green, No-Show rose, Cancelled gray. */
export const DISPOSITION_LOOK: Record<DemoDisposition, { Icon: typeof CheckCircle2; pill: string }> = {
  completed: { Icon: CheckCircle2, pill: OK_PILL },
  no_show: { Icon: UserX, pill: `${PILL} border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300` },
  cancelled: { Icon: CalendarX2, pill: MUTED_PILL },
}

/** A picked After The Demo item: its icon in its color, then its text. */
export function ReviewPickLabel({ pick, className }: { pick: DemoReviewPick; className?: string }) {
  const { t } = useTranslation()
  return <span className={`inline-flex min-w-0 items-center gap-1 ${className ?? ''}`}><ReviewChoiceGlyph item={pick} className="h-3 w-3" /><span className="truncate">{reviewPickText(pick, t)}</span></span>
}

/**
 * The Reviewed pill (v1.582.0): a Completed demo shows its Technical Assessment's icon and name
 * and its Technical Sentiment's icon (named on hover); a No-Show or Cancelled demo shows that.
 * Null before the review.
 */
export function DemoReviewedPill({ demo }: { demo: Partial<Pick<DemoSummary, 'disposition' | 'assessment' | 'sentiment'>> }) {
  const { t } = useTranslation()
  const disposition = demo.disposition ?? null
  if (!disposition) return null
  const look = DISPOSITION_LOOK[disposition]
  const word = t(`demos.review.disposition.${disposition}`)
  if (disposition !== 'completed' || !demo.assessment) {
    return <span className={look.pill}><look.Icon className="h-3 w-3" />{word}</span>
  }
  const assessment = reviewPickText(demo.assessment, t)
  const sentiment = demo.sentiment ? reviewPickText(demo.sentiment, t) : null
  const hint = [word, assessment, sentiment].filter(Boolean).join(' · ')
  return (
    <span className={`${MUTED_PILL} max-w-full`} title={hint} aria-label={hint}>
      <ReviewChoiceGlyph item={demo.assessment} className="h-3 w-3" />
      <span className="truncate">{assessment}</span>
      {demo.sentiment && <ReviewChoiceGlyph item={demo.sentiment} className="h-3 w-3" />}
    </span>
  )
}

/** The pills the Demos list keeps (v1.544.0): the ones that ask for something now. Planned shows as the icon and edge only; Reviewed shows its review (v1.582.0). */
const LIST_PILLS: ReadonlySet<DemoCardStatus> = new Set(['soon', 'running', 'review', 'abandoned'])

/** Where a demo stands: reviewed, needs review, starting soon or planned. `inList` leaves out Planned and Reviewed. */
export function DemoStatusPill({ demo, inList = false }: { demo: DemoStatusInput; inList?: boolean }) {
  const { t } = useTranslation()
  const status = demoCardStatus(demo)
  if (status === 'reviewed' && demo.disposition) return <DemoReviewedPill demo={demo} />
  if (inList && !LIST_PILLS.has(status)) return null
  if (status === 'running' && demoLiveState({ runStartedAt: demo.runStartedAt ?? null, runEndedAt: demo.runEndedAt ?? null })) return <DemoLivePill demo={{ runStartedAt: demo.runStartedAt ?? null, runEndedAt: demo.runEndedAt ?? null, runPausedAt: demo.runPausedAt ?? null, runPausedSeconds: demo.runPausedSeconds ?? 0 }} />
  const { Icon, label, pill } = LOOK[status]
  return <span className={pill}><Icon className="h-3 w-3" />{t(label)}</span>
}

/** The current time, moved on every second while `on`, so a clock on the page counts up. */
function useSecondTick(on: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!on) return undefined
    setNow(new Date())
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [on])
  return now
}

const LIVE_PILL = `${PILL} border-emerald-300 bg-emerald-50 font-semibold text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`
const PAUSED_PILL = `${PILL} border-amber-300 bg-amber-50 font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300`

/**
 * A demo in progress (v1.551.0): Live or Paused, with the time in that state, counting up. Live leaves out pauses;
 * Paused counts from when the pause began. `large` is the demo header's size. Nothing when the demo is not running.
 */
export function DemoLivePill({ demo, large = false }: { demo: Pick<DemoSummary, 'runStartedAt' | 'runEndedAt'> & Partial<Pick<DemoSummary, 'runPausedAt' | 'runPausedSeconds'>>; large?: boolean }) {
  const { t } = useTranslation()
  const running = !!demo.runStartedAt && !demo.runEndedAt
  const now = useSecondTick(running)
  const live = demoLiveState(demo, now)
  if (!live) return null
  const time = formatRunClock(live.seconds)
  const paused = live.state === 'paused'
  const Icon = paused ? PauseCircle : Radio
  const hint = t(paused ? 'demos.status.paused_hint' : 'demos.status.live_hint', { time })
  return (
    <span className={`${paused ? PAUSED_PILL : LIVE_PILL} ${large ? 'px-2.5 py-1 text-xs' : ''}`} title={hint} aria-label={hint}>
      <Icon className={`${large ? 'h-3.5 w-3.5' : 'h-3 w-3'} ${paused ? '' : 'animate-pulse'}`} aria-hidden="true" />
      {t(paused ? 'demos.status.paused' : 'demos.status.live')}
      <span className="font-mono tabular-nums">{time}</span>
    </span>
  )
}

/** The status icon in a soft circle of its color, where a demo card used to show the plain monitor icon. Named on hover. */
export function DemoStatusIcon({ status }: { status: DemoCardStatus }) {
  const { t } = useTranslation()
  const { Icon, label, tone } = LOOK[status]
  return (
    <span role="img" title={t(label)} aria-label={t(label)} className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${tone}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />
    </span>
  )
}

/** The card's left edge in the status color (Tailwind classes, with `border-l-4`). */
export const demoStatusEdge = (status: DemoCardStatus): string => `border-l-4 ${LOOK[status].edge}`

/** The mark on a demo planned from a Demo Template; the template's name shows on hover. Nothing when none was used. */
export function DemoTemplateMark({ demo, className = 'h-3.5 w-3.5' }: { demo: Pick<DemoSummary, 'templateName'>; className?: string }) {
  const { t } = useTranslation()
  if (!demo.templateName) return null
  const label = t('demos.templates.used', { name: demo.templateName })
  return (
    <span role="img" title={label} aria-label={label} className="inline-flex shrink-0 text-violet-600 dark:text-violet-400">
      <LayoutTemplate className={className} aria-hidden="true" />
    </span>
  )
}

/** The mark on a demo whose run the app ended (paused or live too long), in the Review note's amber. Nothing otherwise. */
export function DemoAutoEndedMark({ demo, className = 'h-3.5 w-3.5' }: { demo: Pick<DemoSummary, 'runAutoEnded'> & Partial<Pick<DemoSummary, 'runAutoEndReason'>>; className?: string }) {
  const { t } = useTranslation()
  if (!demo.runAutoEnded) return null
  const label = demo.runAutoEndReason === 'overran'
    ? t('demos.run.auto_ended_mark_overran', { hours: DEMO_AUTO_END_OVERRUN_HOURS })
    : t('demos.run.auto_ended_mark', { hours: DEMO_AUTO_END_PAUSE_HOURS })
  return (
    <span role="img" title={label} aria-label={label} className="inline-flex shrink-0 text-amber-800 dark:text-amber-300">
      <TimerOff className={className} aria-hidden="true" />
    </span>
  )
}

/** An ACV as money (USD, like the Activities page's ACV figures), compact for a metric card. */
export function formatDemoAcv(acv: number, language: string, compact = false): string {
  try {
    return new Intl.NumberFormat(language, { style: 'currency', currency: 'USD', maximumFractionDigits: compact && acv >= 1000 ? 1 : 0, ...(compact ? { notation: 'compact' as const } : {}) }).format(acv)
  } catch {
    return 'USD ' + Math.round(acv).toLocaleString('en-US')
  }
}
