import { useTranslation } from 'react-i18next'
import { CalendarClock, CheckCircle2, ClipboardCheck, LayoutTemplate, Package, PlayCircle, XCircle } from 'lucide-react'
import { DynamicIcon, getIconComponent } from '../ui/icon-picker.js'
import { demoPhase, type DemoProductRef, type DemoSummary } from '../../../shared/demoRecord.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'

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

/** Where a demo stands: reviewed, needs review, starting soon or planned. */
export function DemoStatusPill({ demo }: { demo: Pick<DemoSummary, 'status' | 'scheduledStart' | 'meetingMinutes'> & Partial<Pick<DemoSummary, 'runStartedAt' | 'runEndedAt'>> }) {
  const { t } = useTranslation()
  if (demo.status === 'completed') return <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.status.reviewed')}</span>
  if (demo.status === 'abandoned') return <span className={MUTED_PILL}><XCircle className="h-3 w-3" />{t('demos.status.abandoned')}</span>
  if (demoNeedsReview(demo)) return <span className={REVIEW_PILL}><ClipboardCheck className="h-3 w-3" />{t('demos.status.needs_review')}</span>
  if (demo.status === 'in_progress') return <span className={INFO_PILL}><PlayCircle className="h-3 w-3" />{t('demos.status.in_progress')}</span>
  if (demoPhase(demo.scheduledStart, demo.meetingMinutes) === 'start') return <span className={WARN_PILL}><PlayCircle className="h-3 w-3" />{t('demos.status.starting_soon')}</span>
  return <span className={INFO_PILL}><CalendarClock className="h-3 w-3" />{t('demos.status.planned')}</span>
}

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

/** An ACV as money (USD, like the Activities page's ACV figures), compact for a metric card. */
export function formatDemoAcv(acv: number, language: string, compact = false): string {
  try {
    return new Intl.NumberFormat(language, { style: 'currency', currency: 'USD', maximumFractionDigits: compact && acv >= 1000 ? 1 : 0, ...(compact ? { notation: 'compact' as const } : {}) }).format(acv)
  } catch {
    return 'USD ' + Math.round(acv).toLocaleString('en-US')
  }
}
