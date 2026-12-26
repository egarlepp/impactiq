import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Database, SlidersHorizontal } from 'lucide-react'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { canOpenAdminSection } from '../../lib/adminSections.js'
import { PLAYBOOKS_PAGE_KEY } from '../../lib/playbookSections.js'
import { InfoPopover } from './info-popover.js'

// The info icon in a card's title bar (v1.623.0): where the card's figures
// come from and where they are set up, with a link to that page for someone
// who can open it. The text is `card_help.<card>.source` / `.setup`.

type SetupPage = 'assessments' | 'playbooks'

/** Which page sets each card up. A new card adds a line here and its two texts in every locale. */
const CARD_SETUP = {
  skill_gaps: ['assessments', 'playbooks'],
  people: ['assessments'],
  criteria: ['assessments'],
  activities: ['assessments'],
  patterns: ['assessments', 'playbooks'],
  skill_coverage: ['assessments', 'playbooks'],
  readiness: ['playbooks'],
} as const satisfies Record<string, readonly SetupPage[]>

export type CardHelpKey = keyof typeof CARD_SETUP

const PAGE: Record<SetupPage, { to: string; label: string }> = {
  assessments: { to: '/admin?section=ai_assessments', label: 'admin.sections.ai_assessments' },
  playbooks: { to: '/playbooks?section=setup_guide', label: 'admin.sections.setup_guide' },
}

export function CardHelp({ card, title, values = {} }: { card: CardHelpKey; title: string; values?: Record<string, number> }) {
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const canOpen: Record<SetupPage, boolean> = {
    assessments: hasPermission(user, 'admin') && canOpenAdminSection(user, 'ai_assessments'),
    playbooks: hasPermission(user, PLAYBOOKS_PAGE_KEY),
  }
  const pages = CARD_SETUP[card].filter((p) => canOpen[p])
  return (
    <InfoPopover ariaLabel={t('card_help.about', { card: title })} widthPx={340}>
      <div className="flex flex-col gap-2.5 text-gray-600 dark:text-gray-300">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
        <div>
          <p className="flex items-center gap-1.5 font-semibold text-gray-800 dark:text-gray-100"><Database className="h-3.5 w-3.5" />{t('card_help.source_heading')}</p>
          <p className="mt-0.5">{t(`card_help.${card}.source`, values)}</p>
        </div>
        <div>
          <p className="flex items-center gap-1.5 font-semibold text-gray-800 dark:text-gray-100"><SlidersHorizontal className="h-3.5 w-3.5" />{t('card_help.setup_heading')}</p>
          <p className="mt-0.5">{t(`card_help.${card}.setup`, values)}</p>
        </div>
        {pages.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-gray-100 pt-2 dark:border-gray-800">
            {pages.map((p) => (
              <Link key={p} to={PAGE[p].to} className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400">
                <ArrowRight className="h-3.5 w-3.5" />{t(PAGE[p].label)}
              </Link>
            ))}
          </div>
        )}
      </div>
    </InfoPopover>
  )
}
