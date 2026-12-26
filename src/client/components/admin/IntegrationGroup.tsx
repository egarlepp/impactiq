import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, CheckCircle2, CircleSlash, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { CardBar } from '../ui/card-bar.js'
import { GROUP_EDGE, IntegrationGroupContext } from './IntegrationGroupEdge.js'

export type IntegrationGroupKind = 'active' | 'inactive'

const KIND_STYLE: Record<IntegrationGroupKind, { icon: LucideIcon; iconClass: string; countClass: string }> = {
  active: {
    icon: CheckCircle2,
    iconClass: 'text-green-700 dark:text-green-400',
    countClass: 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300',
  },
  inactive: {
    icon: CircleSlash,
    iconClass: 'text-gray-500 dark:text-gray-400',
    countClass: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  },
}

// One of the two groups on Admin → Integrations: integrations that are set up
// and in use (open by default), and those that aren't (closed by default).
// The header names the group and how many cards it holds; the cards keep
// their own expand/collapse inside it.
export function IntegrationGroup({
  kind,
  count,
  defaultOpen,
  children,
}: {
  kind: IntegrationGroupKind
  count: number
  defaultOpen: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(defaultOpen)
  const Chevron = open ? ChevronDown : ChevronRight
  const style = KIND_STYLE[kind]
  const KindIcon = style.icon
  const bodyId = `integration-group-${kind}`
  return (
    <section className="flex flex-col gap-3">
      <CardBar pad="none" className={cn('flex-nowrap rounded-lg', GROUP_EDGE[kind])}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={bodyId}
          title={open ? t('admin.integrations.groups.collapse') : t('admin.integrations.groups.expand')}
          className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left"
        >
          <Chevron className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
          <KindIcon className={cn('h-4 w-4 shrink-0', style.iconClass)} />
          <span className="shrink-0 text-sm font-semibold text-gray-900 dark:text-gray-100">{t(`admin.integrations.groups.${kind}_title`)}</span>
          <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums', style.countClass)}>{count}</span>
          <span className="ml-1 min-w-0 truncate text-xs text-gray-500 dark:text-gray-400">{t(`admin.integrations.groups.${kind}_hint`)}</span>
        </button>
      </CardBar>
      {open && (
        <div id={bodyId} className="flex flex-col gap-4">
          {count === 0
            ? <p className="px-1 text-xs text-gray-500 dark:text-gray-400">{t(`admin.integrations.groups.${kind}_empty`)}</p>
            : <IntegrationGroupContext.Provider value={kind}>{children}</IntegrationGroupContext.Provider>}
        </div>
      )}
    </section>
  )
}
