import { useMemo, useState, type ComponentType, type ReactNode, type ThHTMLAttributes } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { CardBar, CardBarNote } from '../ui/card-bar.js'
import { cn } from '../../lib/utils.js'

// v1.526.0: the one look every leader dashboard shares. KPI metric cards
// (tinted panel, icon chip, faded background icon, uppercase label, bold
// value, optional subtext), titled cards whose icon follows the active
// theme's primary color, and tables with grey Title Case headers where
// every column sorts. A new dashboard builds from these, never its own copy.

type IconType = ComponentType<{ className?: string }>

// ─── KPI metric cards ────────────────────────────────────────────────

export type KpiColor = 'indigo' | 'rose' | 'emerald' | 'sky' | 'amber' | 'violet' | 'teal' | 'orange' | 'gray'

// Every color has the same recipe: a -100 tint with a -200 border. A -50 tint is nearly
// the page color of some themes, so a card disappeared into the page (v1.623.1).
const KPI_STYLES: Record<KpiColor, { bg: string; text: string; iconBg: string; iconFg: string; watermark: string }> = {
  indigo:  { bg: 'border-indigo-200 bg-indigo-100 dark:border-indigo-800/60 dark:bg-indigo-950/70', text: 'text-indigo-900 dark:text-indigo-100', iconBg: 'bg-indigo-200 dark:bg-indigo-900/80', iconFg: 'text-indigo-700 dark:text-indigo-300', watermark: 'text-indigo-300 dark:text-indigo-700/60' },
  rose:    { bg: 'border-rose-200 bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/70', text: 'text-rose-900 dark:text-rose-100', iconBg: 'bg-rose-200 dark:bg-rose-900/80', iconFg: 'text-rose-700 dark:text-rose-300', watermark: 'text-rose-300 dark:text-rose-700/60' },
  emerald: { bg: 'border-emerald-200 bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/70', text: 'text-emerald-900 dark:text-emerald-100', iconBg: 'bg-emerald-200 dark:bg-emerald-900/80', iconFg: 'text-emerald-700 dark:text-emerald-300', watermark: 'text-emerald-300 dark:text-emerald-700/60' },
  sky:     { bg: 'border-sky-200 bg-sky-100 dark:border-sky-800/60 dark:bg-sky-950/70', text: 'text-sky-900 dark:text-sky-100', iconBg: 'bg-sky-200 dark:bg-sky-900/80', iconFg: 'text-sky-700 dark:text-sky-300', watermark: 'text-sky-300 dark:text-sky-700/60' },
  amber:   { bg: 'border-amber-200 bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/70', text: 'text-amber-900 dark:text-amber-100', iconBg: 'bg-amber-200 dark:bg-amber-900/80', iconFg: 'text-amber-700 dark:text-amber-300', watermark: 'text-amber-300 dark:text-amber-700/60' },
  violet:  { bg: 'border-violet-200 bg-violet-100 dark:border-violet-800/60 dark:bg-violet-950/70', text: 'text-violet-900 dark:text-violet-100', iconBg: 'bg-violet-200 dark:bg-violet-900/80', iconFg: 'text-violet-700 dark:text-violet-300', watermark: 'text-violet-300 dark:text-violet-700/60' },
  teal:    { bg: 'border-teal-200 bg-teal-100 dark:border-teal-800/60 dark:bg-teal-950/70', text: 'text-teal-900 dark:text-teal-100', iconBg: 'bg-teal-200 dark:bg-teal-900/80', iconFg: 'text-teal-700 dark:text-teal-300', watermark: 'text-teal-300 dark:text-teal-700/60' },
  orange:  { bg: 'border-orange-200 bg-orange-100 dark:border-orange-800/60 dark:bg-orange-950/70', text: 'text-orange-900 dark:text-orange-100', iconBg: 'bg-orange-200 dark:bg-orange-900/80', iconFg: 'text-orange-700 dark:text-orange-300', watermark: 'text-orange-300 dark:text-orange-700/60' },
  gray:    { bg: 'border-gray-300 bg-gray-100 dark:border-gray-700 dark:bg-gray-900', text: 'text-gray-900 dark:text-gray-100', iconBg: 'bg-gray-200 dark:bg-gray-800', iconFg: 'text-gray-700 dark:text-gray-300', watermark: 'text-gray-300 dark:text-gray-700/60' },
}

// The KPI card colors in order, for dashboards that hand them out by index.
export const KPI_COLORS: KpiColor[] = ['indigo', 'rose', 'emerald', 'sky', 'amber', 'violet', 'teal', 'orange']

export function KpiCard({
  label,
  value,
  sub,
  Icon,
  color,
  title,
  children,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  Icon: IconType
  color: KpiColor
  title?: string
  // Extra content beside the value, e.g. a TrendChip.
  children?: ReactNode
}) {
  const c = KPI_STYLES[color]
  return (
    <div className={cn('relative flex items-start gap-3 overflow-hidden rounded-xl border p-4', c.bg)} title={title}>
      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', c.iconBg)}>
        <Icon className={cn('h-5 w-5', c.iconFg)} />
      </div>
      <div className="relative min-w-0 flex-1">
        <p className={cn('text-xs font-semibold uppercase tracking-wide', c.text)}>{label}</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-2">
          <p className={cn('min-w-0 break-words text-xl font-bold leading-tight tabular-nums', c.text)}>{value}</p>
          {children}
        </div>
        {sub != null && sub !== '' && (
          <p className="mt-0.5 line-clamp-2 text-xs text-gray-600 dark:text-gray-300" title={typeof sub === 'string' ? sub : undefined}>{sub}</p>
        )}
      </div>
      <Icon className={cn('pointer-events-none absolute -right-2 -top-2 h-16 w-16 opacity-30', c.watermark)} />
    </div>
  )
}

// Grid for a row of KPI cards. v1.528.0: the cards stretch to fill the row at
// any width (auto-fit), wrapping to a new row only below ~12rem a card, so
// currency values are never cut off and no empty column is left on wide screens.
export function KpiGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3', className)}>{children}</div>
}

// ─── Titled cards ────────────────────────────────────────────────────

// The theme's primary color (Admin → Themes), with the default blues as the
// fallback before branding loads.
export const THEME_ICON_CLASS = 'theme-icon text-[var(--color-primary-light,#4f46e5)] dark:text-[var(--color-primary-dark,#818cf8)]'

export function DashCardTitle({ icon: Icon, children, className }: { icon: IconType; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-100">
        <Icon className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} />
        <span className="min-w-0">{children}</span>
      </h3>
    </div>
  )
}

export function DashCard({
  title,
  icon,
  sub,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  icon?: IconType
  sub?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <div className={cn('rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-900', className)}>
      {title != null && icon && (
        <CardBar pad="lg">
          <DashCardTitle icon={icon} className="min-w-0 flex-1">{title}</DashCardTitle>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </CardBar>
      )}
      {sub != null && sub !== '' && <CardBarNote pad="lg">{sub}</CardBarNote>}
      <div className={bodyClassName}>{children}</div>
    </div>
  )
}

// ─── Tables ──────────────────────────────────────────────────────────

// Wrapper around a table: rounded border, scrolls sideways when narrow.
export const DASH_TABLE_WRAP = 'overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700'
export const DASH_TABLE = 'w-full text-sm'
// Grey header row; Title Case text (never CSS uppercase) so acronyms such as
// ACV, AI and SE stay readable as written in the locale files.
export const DASH_THEAD = 'border-b border-gray-200 bg-gray-100 text-xs font-semibold text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300'
export const DASH_TR = 'border-b border-gray-100 last:border-b-0 dark:border-gray-800'
export const DASH_TD = 'px-3 py-2'

export type SortDir = 'asc' | 'desc'
export type SortValue = string | number | null | undefined
export type SortGetters<T> = Record<string, (row: T) => SortValue>

function compareValues(a: SortValue, b: SortValue): number {
  const an = a == null || a === ''
  const bn = b == null || b === ''
  if (an && bn) return 0
  if (an) return 1
  if (bn) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

export function sortRows<T>(rows: T[], getter: ((row: T) => SortValue) | undefined, dir: SortDir): T[] {
  if (!getter) return rows
  const copy = rows.slice()
  copy.sort((x, y) => {
    const cmp = compareValues(getter(x), getter(y))
    // Blanks stay last whichever way the column sorts.
    const xv = getter(x), yv = getter(y)
    if (xv == null || xv === '' || yv == null || yv === '') return cmp
    return dir === 'asc' ? cmp : -cmp
  })
  return copy
}

// Sort state for one table. Click a header: ascending, descending, then back
// to the order the server sent. Numbers compare as numbers.
export function useSort<T>(rows: T[], getters: SortGetters<T>, initial?: { key: string; dir: SortDir }) {
  const [sortKey, setSortKey] = useState<string | null>(initial?.key ?? null)
  const [sortDir, setSortDir] = useState<SortDir>(initial?.dir ?? 'asc')
  function toggle(key: string) {
    if (sortKey !== key) { setSortKey(key); setSortDir('asc'); return }
    if (sortDir === 'asc') { setSortDir('desc'); return }
    setSortKey(null); setSortDir('asc')
  }
  const sorted = useMemo(
    () => (sortKey ? sortRows(rows, getters[sortKey], sortDir) : rows),
    // getters are rebuilt each render by callers; key on the sort itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, sortKey, sortDir],
  )
  return { sorted, sortKey, sortDir, toggle, sortBy: (key: string) => getters[key] }
}

// Sorts a tree whose rows arrive flat and pre-ordered (each parent followed by
// its descendants, depth in `level`): siblings are reordered, every child
// stays under its parent.
export function sortTreeRows<T extends { level: number }>(rows: T[], getter: ((row: T) => SortValue) | undefined, dir: SortDir): T[] {
  if (!getter) return rows
  type Node = { row: T; kids: Node[] }
  const root: Node[] = []
  const stack: Node[] = []
  for (const row of rows) {
    const node: Node = { row, kids: [] }
    while (stack.length > 0 && stack[stack.length - 1]!.row.level >= row.level) stack.pop()
    if (stack.length === 0) root.push(node); else stack[stack.length - 1]!.kids.push(node)
    stack.push(node)
  }
  const out: T[] = []
  const walk = (nodes: Node[]) => {
    const ordered = sortRows(nodes, (n) => getter(n.row), dir)
    for (const n of ordered) { out.push(n.row); walk(n.kids) }
  }
  walk(root)
  return out
}

export function useTreeSort<T extends { level: number }>(rows: T[], getters: SortGetters<T>) {
  const s = useSort(rows, getters)
  const sorted = useMemo(
    () => (s.sortKey ? sortTreeRows(rows, getters[s.sortKey], s.sortDir) : rows),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, s.sortKey, s.sortDir],
  )
  return { ...s, sorted }
}

// A sortable header cell. Every dashboard column uses it; the faint arrows
// show a column sorts before it is clicked.
export function SortTh({
  label,
  colKey,
  sort,
  align = 'left',
  className,
  ...rest
}: {
  label: ReactNode
  colKey: string
  sort: { sortKey: string | null; sortDir: SortDir; toggle: (k: string) => void }
  align?: 'left' | 'center' | 'right'
  className?: string
} & Omit<ThHTMLAttributes<HTMLTableCellElement>, 'align'>) {
  const active = sort.sortKey === colKey
  const Arrow = !active ? ArrowUpDown : sort.sortDir === 'asc' ? ArrowUp : ArrowDown
  const justify = align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start'
  return (
    <th
      className={cn('px-3 py-2 font-semibold', align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left', className)}
      aria-sort={active ? (sort.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
      {...rest}
    >
      <button
        type="button"
        onClick={() => sort.toggle(colKey)}
        className={cn('inline-flex w-full items-center gap-1 hover:text-gray-900 dark:hover:text-white', justify)}
      >
        <span>{label}</span>
        <Arrow className={cn('h-3 w-3 shrink-0', active ? THEME_ICON_CLASS : 'opacity-40')} />
      </button>
    </th>
  )
}
