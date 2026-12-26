import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Database, Lock, MessageCircleQuestion, SlidersHorizontal, type LucideIcon } from 'lucide-react'
import { useCurrentUser } from '../../hooks/useCurrentUser.js'
import {
  DASHBOARD_CARD_HELP, DASHBOARD_HELP, canOpenHelpPage, helpPageHref, helpPageLabelKey,
  type DashboardCardHelpKey, type HelpPage,
} from '../../lib/dashboardHelp.js'
import type { DashboardTab } from '../../lib/dashboardTabs.js'
import { InfoPopover } from '../ui/info-popover.js'

function HelpSection({ icon: Icon, heading, text }: { icon: LucideIcon; heading: string; text: string }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 font-semibold text-gray-800 dark:text-gray-100"><Icon className="h-3.5 w-3.5 shrink-0" />{heading}</p>
      <p className="mt-0.5">{text}</p>
    </div>
  )
}

function HelpPopover({ title, textKey, withQuestion = false, pages }: { title: string; textKey: string; withQuestion?: boolean; pages: readonly HelpPage[] }) {
  const { t, i18n } = useTranslation()
  const { user } = useCurrentUser()
  const open = pages.filter((p) => canOpenHelpPage(user, p))
  const closed = pages.filter((p) => !open.includes(p)).map((p) => t(helpPageLabelKey(p)))
  return (
    // InfoPopover keeps its box on screen; 320 fits the narrowest phone.
    <InfoPopover ariaLabel={t('card_help.about', { card: title })} widthPx={Math.min(360, window.innerWidth - 16)}>
      <div className="flex flex-col gap-2.5 text-gray-600 dark:text-gray-300">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
        {withQuestion && <HelpSection icon={MessageCircleQuestion} heading={t('dashboard_help.question_heading')} text={t(`${textKey}.question`)} />}
        <HelpSection icon={Database} heading={t('card_help.source_heading')} text={t(`${textKey}.source`)} />
        <HelpSection icon={SlidersHorizontal} heading={t('card_help.setup_heading')} text={t(`${textKey}.setup`)} />
        {(open.length > 0 || closed.length > 0) && (
          <div className="flex flex-col gap-1.5 border-t border-gray-100 pt-2 dark:border-gray-800">
            {open.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {open.map((p) => (
                  <Link key={p} to={helpPageHref(p)} className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400">
                    <ArrowRight className="h-3.5 w-3.5" />{t(helpPageLabelKey(p))}
                  </Link>
                ))}
              </div>
            )}
            {closed.length > 0 && (
              <p className="flex items-start gap-1.5 text-gray-500 dark:text-gray-400">
                <Lock className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{t('dashboard_help.ask_admin', { pages: new Intl.ListFormat(i18n.language, { type: 'disjunction' }).format(closed) })}</span>
              </p>
            )}
          </div>
        )}
      </div>
    </InfoPopover>
  )
}

/** Beside a dashboard's title: the question it answers, where the figures come from, where they are set up. */
export function DashboardHelp({ tab, title }: { tab: DashboardTab; title: string }) {
  return <HelpPopover title={title} textKey={`dashboard_help.tabs.${tab}`} withQuestion pages={DASHBOARD_HELP[tab]} />
}

/** In a card's title bar, only where its data or setup differs from the rest of the dashboard. */
export function DashboardCardHelp({ card, title }: { card: DashboardCardHelpKey; title: string }) {
  return <HelpPopover title={title} textKey={`dashboard_help.cards.${card}`} pages={DASHBOARD_CARD_HELP[card]} />
}
