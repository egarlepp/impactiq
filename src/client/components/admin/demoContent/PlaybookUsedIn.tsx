import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ListChecks, Waypoints } from 'lucide-react'
import { cn } from '../../../lib/utils.js'
import { PLAYBOOK_SECTION_STEP, type PlaybookSection } from '../../../lib/playbookSections.js'
import { THEME_SOFT, THEME_TEXT } from '../../demos/plan/planUi.js'
import { SETUP_STEP_TIER } from '../../../../shared/playbookSetup.js'
import { TIER_ICONS } from './setupTierIcons.js'

// The "Used in" strip at the top of a Playbooks page (v1.594.0): where the page's content shows up in a demo,
// and whether the Setup Guide counts it as required, recommended, optional or starter content. The text is the
// guide's own (admin.playbook_setup.steps.<step>.used), so the two never disagree. No fetch: it is all static.

export function PlaybookUsedIn({ section }: { section: PlaybookSection }) {
  const { t } = useTranslation()
  if (section === 'setup_guide') return null
  const step = PLAYBOOK_SECTION_STEP[section]
  const tier = SETUP_STEP_TIER[step]
  const TierIcon = TIER_ICONS[tier]
  const tierLabel = t(`admin.playbook_setup.tier_short.${tier}`)
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-gray-700 dark:bg-gray-800">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-gray-600 dark:text-gray-300">
        <Waypoints className={cn('h-3.5 w-3.5 shrink-0', THEME_TEXT)} />
        <span className="font-medium text-gray-900 dark:text-gray-100">{t('admin.playbook_setup.used_in')}</span>
        <span>{t(`admin.playbook_setup.steps.${step}.used`)}</span>
      </span>
      <span
        className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-medium', THEME_SOFT, THEME_TEXT)}
        title={t('admin.playbook_setup.tier_title', { tier: tierLabel })}
      >
        <TierIcon className="h-3 w-3" />
        {tierLabel}
      </span>
      <Link
        to="/playbooks?section=setup_guide"
        className={cn('ml-auto inline-flex items-center gap-1 whitespace-nowrap font-medium hover:underline', THEME_TEXT)}
      >
        <ListChecks className="h-3.5 w-3.5" />
        {t('admin.sections.setup_guide')}
      </Link>
    </div>
  )
}
