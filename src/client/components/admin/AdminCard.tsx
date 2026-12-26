import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import { CardBar, CardBarNote } from '../ui/card-bar.js'

/**
 * An Admin card with the theme's title bar (v1.626.0): icon and title on the
 * left, badges and buttons on the right, and the description under the bar at
 * the card's full width. `flush` is for a table or a list of rows that reaches
 * the card's edges.
 */
export function AdminCard({ icon: Icon, title, badge, description, actions, flush = false, className, children }: {
  icon: LucideIcon
  title: ReactNode
  /** Shown right after the title: a count, a state. */
  badge?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  flush?: boolean
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn('rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900', className)}>
      <CardBar pad="none" className="px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Icon className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} aria-hidden="true" />
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
          {badge}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </CardBar>
      {flush ? (
        <>
          {description && <CardBarNote pad="none" className="px-5">{description}</CardBarNote>}
          {children}
        </>
      ) : (
        <div className="flex flex-col gap-3 p-5">
          {description && <CardBarNote className="mb-0">{description}</CardBarNote>}
          {children}
        </div>
      )}
    </div>
  )
}
