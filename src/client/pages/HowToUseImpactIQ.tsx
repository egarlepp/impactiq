import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import type { Components } from 'react-markdown'
import { BookOpenCheck, ArrowLeft, ArrowRight, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, List } from 'lucide-react'
import { CardBar } from '../components/ui/card-bar.js'
import { PageHeader } from '../components/ui/page-header.js'
import { MarkdownProse } from '../components/ui/markdown-prose.js'
import { Spinner } from '../components/ui/spinner.js'
import { useCurrentUser, hasPermission } from '../hooks/useCurrentUser.js'
import { APP_PAGES, SETTINGS_PAGE } from '../lib/appPages.js'
import { howToUseHref, howToUseText, howToUseSectionFromHash, visibleHowToUseGroups, type HowToUseGroupKey } from '../lib/howToUse.js'
import { useDemosEnabled, useDemosSettled } from '../store/demos.js'
import { cn } from '../lib/utils.js'

// v1.367.0: a standalone, app-wide "user manual" — distinct from Guide.tsx,
// which only documents per-Activity-Type "when to use this type" content.
// Its text is the `how_to_use` i18n namespace, Markdown rendered through
// MarkdownProse. Reached from the banner on the Guide page, the header's ?
// button and global search.
//
// v1.625.0: two columns. The menu lists the sections in the groups of
// lib/howToUse.ts, and the one that is open shows beside it. The open section
// is the URL's hash (/guide/how-to-use#howto-<id>), so links to a section and
// the browser's Back button work without any state here.

export default function HowToUseImpactIQ() {
  const { t } = useTranslation()
  const { hash } = useLocation()
  const { user } = useCurrentUser()
  const demosEnabled = useDemosEnabled()
  const settled = useDemosSettled()
  const groups = useMemo(() => visibleHowToUseGroups(user, demosEnabled), [user, demosEnabled])
  const sections = groups.flatMap((g) => g.sections)

  // A section this person can't open, or an unknown one, falls back to the first.
  const requested = howToUseSectionFromHash(hash)
  const index = Math.max(0, sections.findIndex((s) => s.id === requested))
  const current = sections[index]
  const currentGroup = groups.find((g) => g.sections.some((s) => s.id === current?.id))?.key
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

  if (!settled || !user || !current) return <div className="flex h-full items-center justify-center"><Spinner className="h-6 w-6" /></div>

  const CurrentIcon = current.icon
  const toggleAllLabel = allOpen ? t('activity.collapse_all') : t('activity.expand_all')

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        icon={BookOpenCheck}
        title={t('how_to_use.title')}
        subtitle={t('how_to_use.subtitle')}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* The menu, the same look as Admin's: groups that fold, with their sections underneath. */}
        <div className="flex max-h-[60%] shrink-0 flex-col border-b border-gray-200 bg-white print:hidden md:max-h-none md:w-72 md:border-b-0 md:border-r dark:border-gray-700 dark:bg-gray-900">
          <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
            <Link to="/guide" className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
              <ArrowLeft className="h-4 w-4" />
              {t('how_to_use.back_to_guide')}
            </Link>
            <div className="flex items-center gap-1">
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
                className={cn(
                  'h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-800 md:flex dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100',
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
            {groups.map((g, i) => {
              const isOpen = openGroups.has(g.key)
              return (
                <div key={g.key} className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.key)}
                    aria-expanded={isOpen}
                    className="flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-gray-900 transition-colors hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800"
                  >
                    <span>{`${i + 1}. ${t(`how_to_use.groups.${g.key}`)}`}</span>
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
          <div className="relative mx-auto flex max-w-4xl flex-col gap-4">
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
            </section>

            <div className="flex flex-wrap justify-between gap-3 print:hidden">
              {previous && (
                <Link to={howToUseHref(previous.id)} className="inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800">
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                  <span><span className="block text-xs text-gray-500 dark:text-gray-400">{t('how_to_use.previous')}</span>{t(`how_to_use.toc.${previous.id}`)}</span>
                </Link>
              )}
              {next && (
                <Link to={howToUseHref(next.id)} className="ml-auto inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-right text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800">
                  <span><span className="block text-xs text-gray-500 dark:text-gray-400">{t('how_to_use.next')}</span>{t(`how_to_use.toc.${next.id}`)}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
