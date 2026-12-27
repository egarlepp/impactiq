import type { ButtonHTMLAttributes, ComponentType, ReactNode } from 'react'
import { Button, type ButtonProps } from '../ui/button.js'
import { CardBar } from '../ui/card-bar.js'
import { cn } from '../../lib/utils.js'

// My Notes: the two title bars its Written and AI views share, one on the list
// and one on the open note. The panes are 6px-rounded cards, so the bars round
// to match and never wrap: buttons lose their label before the title does.

const BAR = 'shrink-0 flex-nowrap rounded-t-[5px]'

/** An icon button in the list's bar. `pressed` marks a view that is switched on. */
export function NotesBarButton({ icon: Icon, label, hint, pressed, ...props }: {
  icon: ComponentType<{ className?: string }>
  label: string
  hint: string
  pressed?: boolean
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'type'>) {
  return (
    <button
      type="button"
      title={hint}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        'inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors',
        pressed
          ? 'bg-blue-100 text-blue-700 dark:bg-white/25 dark:text-white'
          : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10',
      )}
      {...props}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  )
}

/** The left pane: its bar with a count and the list's own buttons, and the list scrolling under it. */
export function NotesListCard({ icon: Icon, title, count, tools, children }: {
  icon: ComponentType<{ className?: string }>
  title: string
  count: number
  tools: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-md border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <CardBar pad="none" className={cn(BAR, 'px-3')}>
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Icon className="theme-icon h-4 w-4 shrink-0" />
          <span className="truncate">{title}</span>
          <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-1.5 text-[11px] tabular-nums text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">{count}</span>
        </h2>
        <div className="flex shrink-0 items-center">{tools}</div>
      </CardBar>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}

/** The open note's bar: its name on the left, its buttons on the right. The pane around it is the `@container`. */
export function NoteTitleBar({ icon, title, extra, children }: {
  icon: ReactNode
  title: string
  extra?: ReactNode
  children: ReactNode
}) {
  return (
    <CardBar pad="none" className={BAR}>
      <h2 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        {icon}
        <span className="truncate" title={title}>{title}</span>
        {extra}
      </h2>
      <div className="flex shrink-0 items-center @4xl:gap-1">{children}</div>
    </CardBar>
  )
}

/**
 * A button in the open note's bar. Its words show while the pane has room for
 * all of them; without them the icon is still named, on hover and to screen readers.
 */
export function NoteBarButton({ icon: Icon, spin, label, hint, className, ...props }: {
  icon: ComponentType<{ className?: string }>
  spin?: boolean
  label: string
  hint?: string | undefined
} & Omit<ButtonProps, 'title' | 'size' | 'children'>) {
  return (
    <Button size="sm" title={hint ?? label} aria-label={label} className={cn('px-2 @4xl:px-3', className)} {...props}>
      <Icon className={cn('h-3 w-3', spin && 'animate-spin')} />
      <BarLabel>{label}</BarLabel>
    </Button>
  )
}

export function BarLabel({ children }: { children: ReactNode }) {
  return <span className="ml-1 hidden @4xl:inline">{children}</span>
}
