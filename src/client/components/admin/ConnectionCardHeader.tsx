import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Lock, Settings as SettingsIcon } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import { Badge } from '../ui/badge.js'
import { CardBar, CardBarNote } from '../ui/card-bar.js'

/**
 * The header of a connection's card (Admin → Integrations): its state and the
 * Configure button. Closed, the description sits under the name; open, the
 * header is the theme's title bar with the description below it.
 */
export function ConnectionCardHeader({ icon: Icon, title, description, configured, locked, open, onToggle }: {
  icon: ComponentType<{ className?: string }>
  title: string
  description: string
  configured: boolean
  /** The install is locked to another CRM, so this one can't be set up. */
  locked: boolean
  open: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation()
  const tone = configured ? 'bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-400' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
  const actions = (
    <div className="flex shrink-0 items-center gap-2">
      <Badge variant={configured ? 'success' : 'secondary'} className="inline-flex items-center gap-1">
        {configured ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
        {configured ? t('admin.integrations.configured') : t('admin.integrations.not_configured')}
      </Badge>
      {locked ? (
        <Badge variant="secondary" className="inline-flex items-center gap-1">
          <Lock className="h-3 w-3" />
          {t('admin.integrations.crm_provider.locked')}
        </Badge>
      ) : (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs text-gray-600 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          <SettingsIcon className="h-3 w-3" />
          {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          {t('admin.integrations.configure')}
        </button>
      )}
    </div>
  )

  if (!open || locked) {
    return (
      <div className="flex items-start justify-between gap-3 p-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className={cn('rounded-md p-2', tone)}><Icon className="h-4 w-4" /></div>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-gray-900 dark:text-gray-100">{title}</p>
            <p className="mt-0.5 line-clamp-2 text-xs text-gray-500 dark:text-gray-400" title={description}>{description}</p>
          </div>
        </div>
        {actions}
      </div>
    )
  }

  return (
    <>
      <CardBar pad="none" className="px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Icon className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} />
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
        </div>
        {actions}
      </CardBar>
      <CardBarNote pad="none" className="px-5">{description}</CardBarNote>
    </>
  )
}
