import type { ComponentType, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BadgeCheck, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '../../../lib/utils.js'
import { PLAYBOOK_SECTION_ICONS, type PlaybookSection } from '../../../lib/playbookSections.js'
import { THEME_ICON_CLASS } from '../../leader/dashboardUi.js'
import { CardBar } from '../../ui/card-bar.js'

// The two cards the Playbooks pages are made of (v1.623.0), each with the
// theme's title bar: the page's own list, and a card that folds.

const COUNT = 'rounded-full border border-gray-200 bg-gray-50 px-1.5 text-[11px] font-semibold tabular-nums text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300'

/**
 * A page's list, titled like the page in the menu. `approvedOnly` marks it as
 * the approved items when a User Created group sits below it. `flush` is for a
 * list of rows that reach the card's edges; other content gets padding.
 */
export function PlaybookListCard({ section, count, approvedOnly = false, flush = false, children }: {
  section: PlaybookSection
  count: number
  approvedOnly?: boolean
  flush?: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const Icon = PLAYBOOK_SECTION_ICONS[section]
  return (
    <div className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <CardBar pad="none" className="justify-start gap-2 px-3">
        <Icon className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} />
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t(`admin.sections.${section}`)}</h3>
        <span className={COUNT}>{count}</span>
        {approvedOnly && (
          <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <BadgeCheck className="h-3.5 w-3.5" />{t('admin.demo_approval.approved_heading')}
          </span>
        )}
      </CardBar>
      <div className={flush ? undefined : 'p-3'}>
        {count === 0 && approvedOnly
          ? <p className="p-4 text-center text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_approval.none_approved')}</p>
          : children}
      </div>
    </div>
  )
}

/** The title bar of a card that folds: the whole bar is the button, and it is colored only while the card is open. */
export function FoldBar({ open, onToggle, icon: Icon, iconClassName, title, help, children }: {
  open: boolean
  onToggle: () => void
  icon: ComponentType<{ className?: string }>
  iconClassName?: string
  title: string
  /** An info icon at the end of the bar, outside the button. */
  help?: ReactNode
  /** What follows the title: a count, a summary. */
  children?: ReactNode
}) {
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <CardBar pad="none" active={open} className="flex-nowrap px-3">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left">
        <Chevron className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
        <Icon className={cn('h-4 w-4 shrink-0', iconClassName ?? THEME_ICON_CLASS)} />
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</span>
        {children}
      </button>
      {help}
    </CardBar>
  )
}
