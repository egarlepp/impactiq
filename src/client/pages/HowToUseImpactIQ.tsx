import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { Components } from 'react-markdown'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, GitCompareArrows, LifeBuoy, List, Search, Users2, X } from 'lucide-react'
import { ActivityTypeCards } from '../components/guide/ActivityTypeCards.js'
import { GuideBanner } from '../components/guide/GuideBanner.js'
import { GuideEmpty } from '../components/guide/GuideEmpty.js'
import { CardBar } from '../components/ui/card-bar.js'
import { PageHeader } from '../components/ui/page-header.js'
import { MarkdownProse } from '../components/ui/markdown-prose.js'
import { Spinner } from '../components/ui/spinner.js'
import { THEME_BORDER, THEME_FILL, THEME_SOFT, THEME_TEXT, THEME_TINT } from '../components/demos/plan/planUi.js'
import { useCurrentUser, hasPermission } from '../hooks/useCurrentUser.js'
import { useGuideDistinctions } from '../hooks/useGuideDistinctions.js'
import { useTeam } from '../hooks/useTeam.js'
import { useTextHighlight } from '../hooks/useTextHighlight.js'
import { GUIDE_TYPE_HASH } from '../lib/activityTypeGuide.js'
import { APP_PAGES, SETTINGS_PAGE } from '../lib/appPages.js'
import { guideSearchItems } from '../lib/guideSearch.js'
import { howToUseHref, howToUseText, howToUseSectionFromHash, visibleHowToUseGroups, type HowToUseGroupKey, type HowToUseSection } from '../lib/howToUse.js'
import { findMatches } from '../lib/searchText.js'
import { useDemosEnabled, useDemosSettled } from '../store/demos.js'
import { cn } from '../lib/utils.js'

// The Guide (/guide): the app's manual, in two columns. The menu lists the
// sections in the groups of lib/howToUse.ts, and the open one shows beside it.
// The open section is the URL's hash (/guide#howto-<id>), so links to a section
// and the browser's Back button work without any state here. Its text is the
// `how_to_use` i18n namespace, Markdown rendered through MarkdownProse; two
// sections also show the team's own text (activity types and Distinctions,
// written in Admin → Activity Types). The search above the menu looks in the
// same items as the header's search does (lib/guideSearch.ts).

/** Router state on a link from a search: the words to mark in the section it opens. */
export interface GuideLinkState { find?: string }

export default function HowToUseImpactIQ() {
  const { t } = useTranslation()
  const { hash, key: visit, state } = useLocation()
  const navigate = useNavigate()
  const { user } = useCurrentUser()
  const demosEnabled = useDemosEnabled()
  const settled = useDemosSettled()
  const groups = useMemo(() => visibleHowToUseGroups(user, demosEnabled), [user, demosEnabled])
  const sections = groups.flatMap((g) => g.sections)
  const { active, activityTypes, subtypesByTypeId } = useTeam()
  const teamId = active && !active.isAll ? active.id : null
  const { distinctions, loading: distinctionsLoading } = useGuideDistinctions(teamId)

  // A section this person can't open, or an unknown one, falls back to the first.
  const requested = howToUseSectionFromHash(hash)
  const index = Math.max(0, sections.findIndex((s) => s.id === requested))
  const current = sections[index]
  const group = groups.find((g) => g.sections.some((s) => s.id === current?.id))
  const currentGroup = group?.key
  const previous = sections[index - 1]
  const next = sections[index + 1]

  const [openGroups, setOpenGroups] = useState<ReadonlySet<HowToUseGroupKey>>(() => new Set<HowToUseGroupKey>(['start']))
  const allOpen = groups.every((g) => openGroups.has(g.key))
  function toggleGroup(key: HowToUseGroupKey) {
    setOpenGroups((prev) => {
      const nextOpen = new Set(prev)
      if (!nextOpen.delete(key)) nextOpen.add(key)
      return nextOpen
    })
  }
  function toggleAll() {
    setOpenGroups(allOpen ? new Set<HowToUseGroupKey>() : new Set(groups.map((g) => g.key)))
  }

  // On a phone the menu folds away once a section is picked.
  const [menuOpen, setMenuOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const currentId = current?.id
  useEffect(() => {
    if (currentGroup) setOpenGroups((prev) => (prev.has(currentGroup) ? prev : new Set(prev).add(currentGroup)))
    setMenuOpen(false)
    contentRef.current?.scrollTo({ top: 0 })
  }, [currentId, currentGroup])

  // The menu's search. Its results take the menu's place while there is text in it.
  const [query, setQuery] = useState('')
  const searchItems = useMemo(
    () => guideSearchItems({ t, groups, demosEnabled, activityTypes, subtypesByTypeId, distinctions }),
    [t, groups, demosEnabled, activityTypes, subtypesByTypeId, distinctions],
  )
  const hits = useMemo(() => findMatches(searchItems, query), [searchItems, query])
  const searching = query.trim() !== ''
  function openHit(hit: (typeof hits)[number] | undefined) {
    if (!hit) return
    navigate(hit.href, { state: { find: hit.inText ? query : '' } satisfies GuideLinkState })
    setMenuOpen(false)
  }

  // A link can open one activity type's card, or mark the words a search found.
  // Both wait for the team's text where the section shows it.
  const target = hash.startsWith(GUIDE_TYPE_HASH) ? hash.slice(1) : ''
  const ready = settled && !!user && (currentId === 'activity_types' ? activityTypes.length > 0 : currentId !== 'distinctions' || !distinctionsLoading)
  useEffect(() => {
    if (target && ready) document.getElementById(target)?.scrollIntoView({ block: 'start' })
  }, [target, ready, visit])
  const find = (state as GuideLinkState | null)?.find ?? ''
  const sectionRef = useRef<HTMLDivElement>(null)
  useTextHighlight(sectionRef, find, `${visit}${currentId}`, ready)

  // Links in the text stay in the app. One to a section or page this person
  // can't open is shown as plain bold text.
  const markdownComponents = useMemo<Components>(() => {
    const readable = new Set(groups.flatMap((g) => g.sections).map((s) => s.id))
    const canOpen = (href: string): boolean => {
      if (href.startsWith('#')) {
        const id = howToUseSectionFromHash(href)
        return id !== null && readable.has(id)
      }
      const page = [...APP_PAGES, SETTINGS_PAGE].find((p) => p.to === href)
      return page !== undefined && hasPermission(user, page.pageKey)
    }
    return {
      a: ({ href = '', children }) => (canOpen(href)
        ? <Link to={href}>{children}</Link>
        : <strong>{children}</strong>),
    }
  }, [groups, user])

  if (!settled || !user || !current || !group) return <div className="flex h-full items-center justify-center"><Spinner className="h-6 w-6" /></div>

  const CurrentIcon = current.icon
  const toggleAllLabel = allOpen ? t('activity.collapse_all') : t('activity.expand_all')

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        icon={LifeBuoy}
        title={t('how_to_use.title')}
        subtitle={t('how_to_use.subtitle')}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* The menu, the same look as Admin's: groups that fold, with their sections underneath. */}
        <div className="flex max-h-[60%] shrink-0 flex-col border-b border-gray-200 bg-white print:hidden md:max-h-none md:w-72 md:border-b-0 md:border-r dark:border-gray-700 dark:bg-gray-900">
          <div className="flex items-center gap-1 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
              <input
                type="search"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setMenuOpen(true) }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('')
                  else if (e.key === 'Enter') openHit(hits[0])
                }}
                placeholder={t('how_to_use.search_placeholder')}
                aria-label={t('how_to_use.search_placeholder')}
                aria-controls="howto-menu"
                className="h-8 w-full rounded-md border border-gray-300 bg-white pl-8 pr-8 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500 [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  title={t('how_to_use.search_clear')}
                  aria-label={t('how_to_use.search_clear')}
                  className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                aria-controls="howto-menu"
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-gray-700 hover:bg-gray-100 md:hidden dark:text-gray-300 dark:hover:bg-gray-800"
              >
                <List className="h-4 w-4" />
                {t('how_to_use.toc_title')}
              </button>
              <button
                type="button"
                onClick={toggleAll}
                title={toggleAllLabel}
                aria-label={toggleAllLabel}
                disabled={searching}
                className={cn(
                  'h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:pointer-events-none disabled:opacity-40 md:flex dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100',
                  menuOpen ? 'flex' : 'hidden',
                )}
              >
                {allOpen ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <nav
            id="howto-menu"
            aria-label={t('how_to_use.toc_title')}
            className={cn('min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2 md:flex', menuOpen ? 'flex' : 'hidden')}
          >
            {searching && hits.length === 0 && (
              <p role="status" className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">{t('search.no_results')}</p>
            )}
            {searching && hits.map((hit) => {
              const Icon = hit.icon
              const isActive = `/guide${hash}` === hit.href
              return (
                <button
                  key={hit.key}
                  type="button"
                  onClick={() => openHit(hit)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn('flex items-start gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors', isActive ? THEME_SOFT : 'hover:bg-gray-100 dark:hover:bg-gray-800')}
                >
                  <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', THEME_TEXT)} />
                  <span className="min-w-0">
                    <span className="block font-medium text-gray-900 dark:text-gray-100">{hit.label}</span>
                    <span className="line-clamp-2 text-xs text-gray-500 dark:text-gray-400">{hit.detail}</span>
                  </span>
                </button>
              )
            })}
            {!searching && groups.map((g, i) => {
              const GroupIcon = g.icon
              const isOpen = openGroups.has(g.key)
              return (
                <div key={g.key} className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.key)}
                    aria-expanded={isOpen}
                    className="flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-gray-900 transition-colors hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800"
                  >
                    <span className="flex items-center gap-2.5">
                      <GroupIcon className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />
                      {`${i + 1}. ${t(`how_to_use.groups.${g.key}`)}`}
                    </span>
                    {isOpen ? <ChevronDown className="h-4 w-4 shrink-0 opacity-60" /> : <ChevronRight className="h-4 w-4 shrink-0 opacity-60" />}
                  </button>
                  {isOpen && (
                    <div className="ml-2 mt-1 flex flex-col gap-0.5">
                      {g.sections.map(({ id, icon: Icon }) => {
                        const isActive = id === current.id
                        return (
                          <Link
                            key={id}
                            to={howToUseHref(id)}
                            onClick={() => setMenuOpen(false)}
                            aria-current={isActive ? 'page' : undefined}
                            className={cn(
                              'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
                              isActive
                                ? 'bg-[color:color-mix(in_srgb,var(--color-primary-light,#2563eb)_10%,transparent)] font-medium text-[color:var(--color-primary-light,#2563eb)] dark:bg-[color:color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_18%,transparent)] dark:text-[color:var(--color-primary-dark,#60a5fa)]'
                                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100',
                            )}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{t(`how_to_use.toc.${id}`)}</span>
                          </Link>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </nav>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <GuideBanner group={group} currentId={current.id} />
        <div ref={contentRef} className="relative min-h-0 flex-1 overflow-y-auto bg-gray-100 p-4 md:p-6 dark:bg-gray-900">
          {/* The world watermark, exactly as on Admin and Playbooks (pages/Admin.tsx
              has the history of why it is sized and blended this way). */}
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
          <div className="relative flex flex-col gap-4">
            <div ref={sectionRef} className="flex flex-col gap-4">
            <section className="rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-900">
              <CardBar pad="lg">
                <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-gray-100">
                  <CurrentIcon className="theme-icon h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                  {t(`how_to_use.${current.id}_title`)}
                </h2>
              </CardBar>
              <MarkdownProse className="text-sm text-gray-700 dark:text-gray-300" components={markdownComponents}>
                {howToUseText(t(`how_to_use.${current.id}_body`), demosEnabled)}
              </MarkdownProse>
              {current.id === 'distinctions' && distinctions && (
                <MarkdownProse className="mt-4 border-t border-gray-200 pt-4 text-sm text-gray-700 dark:border-gray-700 dark:text-gray-300">{distinctions}</MarkdownProse>
              )}
            </section>
            {(current.id === 'activity_types' || current.id === 'distinctions') && !teamId && (
              <GuideEmpty icon={Users2} title={t('guide.select_team_title')} body={t('guide.select_team_body')} />
            )}
            {current.id === 'activity_types' && teamId && <ActivityTypeCards target={target} />}
            {current.id === 'distinctions' && teamId && !distinctionsLoading && !distinctions && (
              <GuideEmpty icon={GitCompareArrows} title={t('guide.empty_title')} body={t('guide.distinctions_empty')} />
            )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch sm:justify-between print:hidden">
              {previous && <SectionLink section={previous} direction="previous" />}
              {next && <SectionLink section={next} direction="next" />}
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  )
}

/** The cards under a section: a quiet one back, and one on in the theme's color with the next page's icon. */
function SectionLink({ section, direction }: { section: HowToUseSection; direction: 'previous' | 'next' }) {
  const { t } = useTranslation()
  const isNext = direction === 'next'
  const Icon = section.icon
  const Arrow = isNext ? ArrowRight : ArrowLeft
  const arrow = <Arrow className={cn('h-5 w-5 shrink-0 transition-transform', isNext ? cn(THEME_TEXT, 'group-hover:translate-x-1') : 'text-gray-400 group-hover:-translate-x-1 dark:text-gray-500')} />
  return (
    <Link
      to={howToUseHref(section.id)}
      className={cn(
        'group flex items-center gap-3 rounded-lg px-4 py-3 transition-shadow hover:shadow-md sm:max-w-md',
        isNext
          ? cn(THEME_TINT, THEME_BORDER, 'shadow-sm sm:ml-auto sm:min-w-80')
          : 'border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900',
      )}
    >
      {!isNext && arrow}
      <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', isNext ? THEME_FILL : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400')}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-xs', isNext ? cn('font-semibold', THEME_TEXT) : 'text-gray-500 dark:text-gray-400')}>{t(`how_to_use.${direction}`)}</span>
        <span className={cn('block text-gray-900 dark:text-gray-100', isNext ? 'text-base font-semibold' : 'text-sm font-medium')}>{t(`how_to_use.toc.${section.id}`)}</span>
      </span>
      {isNext && arrow}
    </Link>
  )
}
