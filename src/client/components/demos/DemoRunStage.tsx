import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Menu } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { openMobileNav } from '../../store/mobileNav.js'
import { STAGE_BG } from './demoRunUi.js'

// The dark stage the Green room and the presenter view stand on (v1.636.0). It
// fills everything beside the sidebar: these two screens have no page header.

export function DemoRunStage({ children, className, overlay }: { children: ReactNode; className?: string; /** Drawn over the stage without scrolling with it. */ overlay?: ReactNode }) {
  return (
    <div className={cn('relative isolate flex min-h-0 flex-1 flex-col overflow-hidden', STAGE_BG)}>
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-5', className)}>{children}</div>
      {overlay}
    </div>
  )
}

/** The way to the sidebar on a phone, where the page header would hold it. */
export function StageMenuButton() {
  const { t } = useTranslation()
  return (
    <button type="button" onClick={openMobileNav} title={t('nav.open_menu')} aria-label={t('nav.open_menu')} className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-white hover:bg-white/10 md:hidden">
      <Menu className="h-5 w-5" />
    </button>
  )
}
