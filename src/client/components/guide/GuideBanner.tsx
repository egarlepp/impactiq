import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { cardBarClass } from '../ui/card-bar.js'
import { howToUseHref, type HowToUseGroup, type HowToUseSectionId } from '../../lib/howToUse.js'
import { cn } from '../../lib/utils.js'
import { useCardBarLook } from '../../store/branding.js'

// White on the dark looks, the theme's fill on the light ones.
const OPEN_PAGE =
  'bg-[var(--color-primary-light,#2563eb)] text-[var(--color-primary-fg-light,#ffffff)] dark:bg-white dark:text-[var(--color-primary-light,#2563eb)]'

/**
 * The band above the open page of the Guide: its group's icon, name and what it
 * covers, and an icon per page of the group to go straight to it. It sits
 * outside the scrolling part, so it stays while you read. Colored by the
 * theme's card title bar look. What fits goes by the band's own width, since
 * the sidebar and the menu beside it can be open or closed: page icons with the
 * open page's name, then icons only, then "2 / 8".
 */
export function GuideBanner({ group, currentId }: { group: HowToUseGroup; currentId: HowToUseSectionId }) {
  const { t } = useTranslation()
  const look = useCardBarLook()
  const Icon = group.icon
  const index = group.sections.findIndex((s) => s.id === currentId)
  const several = group.sections.length > 1
  const name = t(`how_to_use.groups.${group.key}`)
  return (
    <div className="shrink-0 border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <div className={cn('@container relative overflow-hidden', cardBarClass(look))}>
        <Icon aria-hidden="true" className="pointer-events-none absolute -bottom-8 left-[64%] hidden h-32 w-32 -rotate-12 text-gray-900/5 @3xl:block print:hidden dark:text-white/[0.06]" />
        <div className="relative flex items-center gap-4 px-4 py-3 md:px-6">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gray-900/5 text-gray-900 ring-1 ring-gray-900/10 dark:bg-white/15 dark:text-white dark:ring-white/25">
            <Icon className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold text-gray-900 dark:text-white">{name}</h2>
            <p className="truncate text-sm text-gray-600 dark:text-white/75">{t(`how_to_use.groups_about.${group.key}`)}</p>
          </div>
          {several && (
            <nav aria-label={name} className="hidden shrink-0 items-center @2xl:flex print:hidden">
              {group.sections.map(({ id, icon: PageIcon }, i) => {
                const isActive = i === index
                const label = t(`how_to_use.toc.${id}`)
                return (
                  <span key={id} className="flex items-center">
                    {i > 0 && <span aria-hidden="true" className={cn('h-0.5 w-4', i <= index ? 'bg-gray-900/40 dark:bg-white/70' : 'bg-gray-900/15 dark:bg-white/25')} />}
                    <Link
                      to={howToUseHref(id)}
                      title={label}
                      aria-label={label}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'flex h-8 min-w-8 items-center justify-center gap-2 rounded-full text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gray-900 dark:focus-visible:ring-white',
                        isActive && cn(OPEN_PAGE, '@5xl:px-3'),
                        !isActive && (i < index
                          ? 'bg-gray-900/15 text-gray-900 hover:bg-gray-900/25 dark:bg-white/25 dark:text-white dark:hover:bg-white/40'
                          : 'bg-gray-900/5 text-gray-700 ring-1 ring-inset ring-gray-900/15 hover:bg-gray-900/15 dark:bg-white/10 dark:text-white/80 dark:ring-white/20 dark:hover:bg-white/25'),
                      )}
                    >
                      <PageIcon className="h-4 w-4 shrink-0" />
                      {isActive && <span className="hidden max-w-72 truncate @5xl:inline">{label}</span>}
                    </Link>
                  </span>
                )
              })}
            </nav>
          )}
          {several && (
            <span className="shrink-0 rounded-full bg-gray-900/5 px-2.5 py-0.5 text-xs font-medium text-gray-900 ring-1 ring-gray-900/15 @2xl:hidden print:hidden dark:bg-white/15 dark:text-white dark:ring-white/25">
              <span aria-hidden="true">{`${index + 1} / ${group.sections.length}`}</span>
              <span className="sr-only">{t('how_to_use.page_of', { page: index + 1, total: group.sections.length })}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
