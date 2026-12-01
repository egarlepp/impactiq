import { Package } from 'lucide-react'
import { DynamicIcon, getIconComponent } from '../ui/icon-picker.js'
import type { DemoProductRef } from '../../../shared/demoRecord.js'

// Small pieces shared by the Demos page's list, form and run sheet.

export const CARD = 'rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800'
export const PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium'
export const MUTED_PILL = `${PILL} border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300`
export const INFO_PILL = `${PILL} border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300`
export const WARN_PILL = `${PILL} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
export const OK_PILL = `${PILL} border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300`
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
