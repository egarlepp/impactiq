import { useEffect } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import { useCurrentUser, hasPermission } from '../hooks/useCurrentUser.js'
import { useDemosEnabled, useDemosSettled } from '../store/demos.js'
import { PageHeader } from '../components/ui/page-header.js'
import { Spinner } from '../components/ui/spinner.js'
import { SideMenu } from '../components/ui/side-menu.js'
import { cn } from '../lib/utils.js'
import {
  DEFAULT_PLAYBOOK_SECTION, PLAYBOOK_SECTION_ICONS, PLAYBOOKS_PAGE_KEY, isPlaybookSection, visiblePlaybookGroups, type PlaybookSection,
} from '../lib/playbookSections.js'
import { DemoUseCasesConfig } from '../components/admin/DemoUseCasesConfig.js'
import { DemoDiscoveryConfig } from '../components/admin/DemoDiscoveryConfig.js'
import { DemoObjectionsConfig } from '../components/admin/DemoObjectionsConfig.js'
import { DemoCompetitorsConfig } from '../components/admin/DemoCompetitorsConfig.js'
import { DemoRescueConfig } from '../components/admin/DemoRescueConfig.js'
import { DemoRolesConfig } from '../components/admin/DemoRolesConfig.js'
import { DemoPainsConfig } from '../components/admin/DemoPainsConfig.js'
import { DemoOpenQuestionsConfig } from '../components/admin/DemoOpenQuestionsConfig.js'
import { DemoStoriesConfig } from '../components/admin/DemoStoriesConfig.js'
import { DemoValueStatementsConfig } from '../components/admin/DemoValueStatementsConfig.js'
import { DemoOutcomesConfig } from '../components/admin/DemoOutcomesConfig.js'
import { DemoPrepStepsConfig } from '../components/admin/DemoPrepStepsConfig.js'
import { DemoReviewChoicesConfig } from '../components/admin/DemoReviewChoicesConfig.js'
import { DocSourcesConfig } from '../components/admin/DocSourcesConfig.js'
import { ProductsConfig } from '../components/admin/ProductsConfig.js'
import { PlaybookSetupGuide } from '../components/admin/PlaybookSetupGuide.js'
import { PlaybookUsedIn } from '../components/admin/demoContent/PlaybookUsedIn.js'

// Playbooks (v1.504.0): the demo content pages, moved out of Admin → Demo
// Content into their own sidebar entry so they can be granted to people who are
// not admins ("playbooks" page key). One sidebar link, then a second-tier menu
// like Admin's; the open section is in the URL (/playbooks?section=<key>).
// v1.562.0: Products (from Admin → Workplace) sits here too. With Demos off
// the page shows only the Products section; the rest is demo content.

export default function Playbooks() {
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const enabled = useDemosEnabled()
  const settled = useDemosSettled()
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('section')
  const groups = visiblePlaybookGroups(enabled)
  const shown = (key: string | null): key is PlaybookSection => isPlaybookSection(key) && groups.some((g) => g.items.includes(key))
  const fallback: PlaybookSection = shown(DEFAULT_PLAYBOOK_SECTION) ? DEFAULT_PLAYBOOK_SECTION : (groups[0]?.items[0] ?? DEFAULT_PLAYBOOK_SECTION)
  const section: PlaybookSection = shown(requested) ? requested : fallback
  const setSection = (key: PlaybookSection, replace = false) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('section', key)
      return next
    }, { replace })
  }
  // An unknown, missing or hidden section lands on the first one, so the URL always names the open page.
  // Waits for the Demos switch to load, or a link to a demo section would be rewritten before it is known.
  useEffect(() => {
    if (settled && requested !== section) setSection(section, true)
    // setSection is rebuilt every render; only the requested section matters.
  }, [requested, section, settled])

  if (!settled || !user) return <div className="flex h-full items-center justify-center"><Spinner className="h-6 w-6" /></div>
  if (!hasPermission(user, PLAYBOOKS_PAGE_KEY)) return <Navigate to="/" replace />

  const group = groups.find((g) => g.items.includes(section))
  const HeaderIcon = PLAYBOOK_SECTION_ICONS[section]

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        icon={HeaderIcon}
        title={t(`admin.sections.${section}`)}
        subtitle={group ? `${t('nav.playbooks')} › ${t(group.labelKey)}` : t('nav.playbooks')}
      />
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Second-tier menu, the same look as Admin's: group headings with their pages underneath. */}
        <SideMenu label={t('nav.playbooks')} current={{ icon: HeaderIcon, name: t(`admin.sections.${section}`), group: group ? t(group.labelKey) : undefined }}>
          {(closeMenu) => <>
            {groups.map((g, idx) => (
              <div key={g.key} className={cn('flex flex-col gap-0.5', idx > 0 && 'mt-1')}>
                <span className="px-3 py-2 text-sm font-medium text-gray-900 dark:text-gray-100">{t(g.labelKey)}</span>
                <div className="ml-2 flex flex-col gap-0.5">
                  {g.items.map((key) => {
                    const Icon = PLAYBOOK_SECTION_ICONS[key]
                    const isActive = section === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => { setSection(key); closeMenu() }}
                        aria-current={isActive ? 'page' : undefined}
                        className={cn(
                          'flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm transition-colors',
                          isActive
                            ? 'bg-[color:color-mix(in_srgb,var(--color-primary-light,#2563eb)_10%,transparent)] font-medium text-[color:var(--color-primary-light,#2563eb)] dark:bg-[color:color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_18%,transparent)] dark:text-[color:var(--color-primary-dark,#60a5fa)]'
                            : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100',
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t(`admin.sections.${key}`)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </>}
        </SideMenu>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div className="relative flex-1 overflow-y-auto bg-gray-100 p-4 md:p-6 dark:bg-gray-900">
            {/* The world watermark, exactly as on Admin (pages/Admin.tsx has the
                history of why it is sized and blended this way). */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20 mix-blend-multiply dark:opacity-20 dark:mix-blend-screen dark:[filter:invert(1)]"
              style={{
                backgroundImage: "url('/world.webp')",
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right center',
                backgroundSize: 'cover',
              }}
            />
            <div className="relative">
              {/* v1.594.0: where this page's content is used in a demo. Demo talk only, so not with Demos off. */}
              {user.signedInWithAccessLink && (
                <p role="note" className="mb-4 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {t('admin.demo_access.playbooks_read_only')}
                </p>
              )}
              {enabled && <PlaybookUsedIn section={section} />}
              {section === 'setup_guide' && <PlaybookSetupGuide />}
              {section === 'demo_steps' && <DemoUseCasesConfig />}
              {section === 'demo_discovery' && <DemoDiscoveryConfig />}
              {section === 'demo_prep_steps' && <DemoPrepStepsConfig />}
              {section === 'demo_objections' && <DemoObjectionsConfig />}
              {section === 'demo_competitors' && <DemoCompetitorsConfig />}
              {section === 'demo_rescue' && <DemoRescueConfig />}
              {section === 'demo_roles' && <DemoRolesConfig />}
              {section === 'demo_pains' && <DemoPainsConfig />}
              {section === 'demo_outcomes' && <DemoOutcomesConfig />}
              {section === 'demo_value_statements' && <DemoValueStatementsConfig />}
              {section === 'demo_stories' && <DemoStoriesConfig />}
              {section === 'demo_open_questions' && <DemoOpenQuestionsConfig />}
              {section === 'demo_what_came_of_it' && <DemoReviewChoicesConfig kinds={['assessment', 'sentiment', 'next_step']} />}
              {section === 'demo_follow_ups' && <DemoReviewChoicesConfig kinds={['follow_up']} />}
              {section === 'doc_sources' && <DocSourcesConfig />}
              {section === 'products' && <ProductsConfig />}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
