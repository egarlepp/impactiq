import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, type LucideIcon } from 'lucide-react'
import { cardBarClass } from '../ui/card-bar.js'
import { useCardBarLook } from '../../store/branding.js'
import { cn } from '../../lib/utils.js'
import type { DashboardTab } from '../../lib/dashboardTabs.js'
import { DashboardHelp } from './DashboardHelp.js'
import { DashboardNavActions, type DashboardNavState } from './DashboardNav.js'

/** An icon that says which timezone the page's times are in, on hover, on focus and on a tap. */
function TimezoneIcon({ timezone, className }: { timezone: string; className: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const text = t('activity.timezone_note', { tz: timezone })
  return (
    <span className={cn('relative shrink-0', className)} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={text}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}
        className="flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:text-white"
      >
        <Clock className="h-3.5 w-3.5" />
      </button>
      {open && (
        // Slate, not gray: a dark bar makes the grays inside it see-through (index.css).
        <span aria-hidden="true" className="absolute right-0 top-full z-50 whitespace-nowrap pt-2 print:hidden">
          <span className="block rounded-md bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg ring-1 ring-white/20">{text}</span>
        </span>
      )}
    </span>
  )
}

/**
 * The bar with the open dashboard's name: its category's icon, the name, the
 * question it answers, Favorite and Pin, then the page's own controls
 * (`children`) and the timezone icon in the far right corner. Colored by the
 * theme's card title bar look, and taller than a card's bar so it leads. On a
 * phone the side rail is hidden, so `phonePicker` stands in for the name.
 */
export function DashboardNameBar({ tab, title, category, icon: Icon, nav, timezone, phonePicker, children }: {
  tab: DashboardTab
  title: string
  category?: string | undefined
  icon?: LucideIcon | undefined
  nav: DashboardNavState
  timezone: string
  phonePicker: ReactNode
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const look = useCardBarLook()
  const question = t(`dashboard_help.tabs.${tab}.question`)
  return (
    <div className="shrink-0 border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <div className={cn('@container flex flex-wrap items-center gap-x-3 gap-y-1.5 px-6 py-1.5 md:min-h-[60px]', cardBarClass(look))}>
        {phonePicker}
        <TimezoneIcon timezone={timezone} className="md:hidden" />
        {/* The basis is the least room the name gets: with less, the controls go under it. */}
        <div className="hidden min-w-0 flex-1 basis-[26rem] items-center gap-3 md:flex">
          {Icon && (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-900/5 text-gray-900 ring-1 ring-gray-900/10 dark:bg-white/15 dark:text-white dark:ring-white/25">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h2 title={title} className="truncate text-xl font-semibold leading-7 text-gray-900 dark:text-white">{title}</h2>
              {category && <span className="hidden shrink-0 text-sm text-gray-500 @3xl:inline dark:text-gray-400">{category}</span>}
              <DashboardHelp tab={tab} title={title} />
            </div>
            <p title={question} className="truncate text-[13px] leading-4 text-gray-600 dark:text-white/75">{question}</p>
          </div>
          <DashboardNavActions tabKey={tab} nav={nav} className="ml-1 shrink-0" />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          {children}
          <TimezoneIcon timezone={timezone} className="hidden md:flex" />
        </div>
      </div>
    </div>
  )
}
