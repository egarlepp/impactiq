import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { BarChart3, CalendarClock, CheckCircle2, ClipboardCheck, Clock, Timer, Trophy, TrendingUp } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { formatDemoAcv } from './demoUi.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import type { DemoMetrics } from '../../../shared/demoBoard.js'

// The Demos page's metric cards, in the App Health tile style (tinted card,
// icon by the number, the same icon as a watermark) at a compact size.

type Tone = 'info' | 'warn' | 'alert' | 'ok' | 'plain'

const TONE: Record<Tone, { card: string; icon: string; text: string; watermark: string }> = {
  info: {
    card: 'border-sky-200 bg-sky-50 dark:border-sky-900/50 dark:bg-sky-950',
    icon: 'text-sky-600 dark:text-sky-400', text: 'text-sky-700 dark:text-sky-300', watermark: 'text-sky-600/10 dark:text-sky-400/10',
  },
  warn: {
    card: 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950',
    icon: 'text-amber-600 dark:text-amber-400', text: 'text-amber-700 dark:text-amber-300', watermark: 'text-amber-600/10 dark:text-amber-400/10',
  },
  alert: {
    card: 'border-rose-200 bg-rose-50 dark:border-rose-900/50 dark:bg-rose-950',
    icon: 'text-rose-600 dark:text-rose-400', text: 'text-rose-700 dark:text-rose-300', watermark: 'text-rose-600/10 dark:text-rose-400/10',
  },
  ok: {
    card: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950',
    icon: 'text-emerald-600 dark:text-emerald-400', text: 'text-emerald-700 dark:text-emerald-300', watermark: 'text-emerald-600/10 dark:text-emerald-400/10',
  },
  plain: {
    card: 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800',
    icon: 'text-gray-400 dark:text-gray-500', text: 'text-gray-800 dark:text-gray-100', watermark: 'text-gray-400/10 dark:text-gray-500/10',
  },
}

function Card({ icon: Icon, tone, value, label, small, title }: { icon: ComponentType<{ className?: string }>; tone: Tone; value: string; label: string; small?: boolean; title?: string }) {
  const s = TONE[tone]
  return (
    <div className={cn('relative overflow-hidden rounded-xl border px-3 py-2.5', s.card)} title={title}>
      <Icon className={cn('pointer-events-none absolute -right-1 top-1/2 h-12 w-12 -translate-y-1/2', s.watermark)} aria-hidden="true" />
      <p className={cn('flex items-center gap-1.5 font-bold', small ? 'min-h-7 text-sm leading-tight' : 'h-7 text-xl leading-none', s.text)}>
        <Icon className={cn('h-4 w-4 shrink-0', s.icon)} />
        {/* A small value (the quarter card) wraps instead of being cut off when eight cards share a row. */}
        <span className={cn('min-w-0', small ? 'break-words' : 'truncate')}>{value}</span>
      </p>
      <p className="mt-0.5 text-xs leading-tight text-gray-600 dark:text-gray-400">{label}</p>
    </div>
  )
}

export function DemoMetricCards({ metrics, quarterLabel }: { metrics: DemoMetrics; /** The current quarter's name under the app's fiscal calendar, e.g. "Q4 FY26". */ quarterLabel: string }) {
  const { t, i18n } = useTranslation()
  // Opportunities on Salesforce, Deals on HubSpot.
  const crmCtx = useCrmLabelContext()
  const hours = (n: number) => t('demos.metrics.hours_value', { hours: n.toLocaleString(undefined, { maximumFractionDigits: 1 }) })
  const next = metrics.minutesToNext
  const untilNext = next === null ? t('demos.metrics.none')
    : next === 0 ? t('demos.metrics.now')
    : next < 60 ? t('demos.minutes', { count: next })
    : next < 2880 ? t('demos.metrics.hours_minutes', { hours: Math.floor(next / 60), minutes: next % 60 })
    : t('demos.metrics.days', { count: Math.floor(next / 1440) })
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8 print:hidden">
      <Card icon={CalendarClock} tone="info" value={String(metrics.upcoming)} label={t('demos.metrics.upcoming')} />
      <Card icon={Timer} tone={next !== null && next <= 60 ? 'warn' : 'plain'} value={untilNext} label={t('demos.metrics.until_next')} />
      <Card icon={ClipboardCheck} tone={metrics.needsReview > 0 ? 'alert' : 'ok'} value={String(metrics.needsReview)} label={t('demos.metrics.needs_review')} />
      <Card icon={CheckCircle2} tone="ok" value={String(metrics.completedToday)} label={t('demos.metrics.completed_today')} />
      <Card icon={Clock} tone="plain" value={hours(metrics.hoursThisWeek)} label={t('demos.metrics.hours_week')} />
      <Card icon={TrendingUp} tone={metrics.pipelineThisWeek > 0 ? 'ok' : 'plain'} value={formatDemoAcv(metrics.pipelineThisWeek, i18n.language, true)} label={t('demos.metrics.pipeline_week')} title={t('demos.metrics.pipeline_week_hint', { context: crmCtx })} />
      <Card icon={Trophy} tone={metrics.impactedThisMonth > 0 ? 'ok' : 'plain'} value={formatDemoAcv(metrics.impactedThisMonth, i18n.language, true)} label={t('demos.metrics.impacted_month')} title={t('demos.metrics.impacted_month_hint', { context: crmCtx, lost: formatDemoAcv(metrics.lostThisMonth, i18n.language, true) })} />
      <Card icon={BarChart3} tone="plain" small value={t('demos.metrics.quarter_value', { count: metrics.quarterDemos, hours: hours(metrics.quarterHours).replace(/ /g, '\u00a0') })} label={`${t('demos.metrics.quarter')} · ${quarterLabel}`} />
    </div>
  )
}
