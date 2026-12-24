import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown, ChevronRight, ChevronLeft, ChevronsUpDown, ChevronsDownUp, Clock, Home, Pin, Search, Star, X,
} from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { cn } from '../../lib/utils.js'
import { THEME_ICON_CLASS } from './dashboardUi.js'
import { MAX_PINNED_DASHBOARDS } from '../../../shared/dashboardNav.js'
import type { DashboardTabGroup } from '../../lib/dashboardTabs.js'

// v1.527.0: Dashboard navigation. The Dashboard page opens on a home
// (DashboardHome); opening a dashboard switches to a second-tier side rail
// (DashboardRail), shaped like Admin's. Up to five dashboards can be pinned
// as a thin tab row (PinnedDashboardTabs) that takes no space when empty.

export interface DashboardNavState {
  pinned: string[]
  favorites: string[]
  recent: string[]
  canPinMore: boolean
  togglePin: (key: string) => boolean
  toggleFavorite: (key: string) => void
}

interface CommonProps {
  groups: DashboardTabGroup[]
  nav: DashboardNavState
  labelOf: (key: string) => string
  onOpen: (key: string) => void
}

function groupOf(groups: DashboardTabGroup[], key: string): DashboardTabGroup | undefined {
  return groups.find((g) => g.tabs.some((tt) => tt.key === key))
}

function matches(label: string, groupLabel: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  return !q || label.toLowerCase().includes(q) || groupLabel.toLowerCase().includes(q)
}

// Star and pin buttons, used beside the dashboard title and on rail rows.
export function DashboardNavActions({ tabKey, nav, size = 'md', className }: {
  tabKey: string
  nav: DashboardNavState
  size?: 'sm' | 'md'
  className?: string
}) {
  const { t } = useTranslation()
  const fav = nav.favorites.includes(tabKey)
  const pinned = nav.pinned.includes(tabKey)
  const pinBlocked = !pinned && !nav.canPinMore
  const favLabel = fav ? t('leader.nav.favorite_remove') : t('leader.nav.favorite_add')
  const pinLabel = pinned ? t('leader.nav.pin_remove') : pinBlocked ? t('leader.nav.pin_limit', { max: MAX_PINNED_DASHBOARDS }) : t('leader.nav.pin_add')
  const btn = size === 'sm'
    ? 'flex h-5 w-5 items-center justify-center rounded'
    : 'flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800'
  const ico = size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'
  return (
    <span className={cn('flex items-center gap-1', className)}>
      <button
        type="button"
        title={favLabel}
        aria-label={favLabel}
        aria-pressed={fav}
        onClick={(e) => { e.stopPropagation(); nav.toggleFavorite(tabKey) }}
        className={cn(btn, fav ? 'text-amber-500 dark:text-amber-400' : 'text-gray-400 hover:text-amber-500 dark:text-gray-500 dark:hover:text-amber-400')}
      >
        <Star className={cn(ico, fav && 'fill-current')} />
      </button>
      <button
        type="button"
        title={pinLabel}
        aria-label={pinLabel}
        aria-pressed={pinned}
        disabled={pinBlocked}
        onClick={(e) => { e.stopPropagation(); nav.togglePin(tabKey) }}
        className={cn(btn, 'disabled:cursor-not-allowed disabled:opacity-40', pinned ? THEME_ICON_CLASS : 'text-gray-400 hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200')}
      >
        <Pin className={cn(ico, pinned && 'fill-current')} />
      </button>
    </span>
  )
}

// The pinned tab row. Renders nothing when no dashboard is pinned, so the
// page gets the space back.
export function PinnedDashboardTabs({ groups, nav, labelOf, onOpen, current }: CommonProps & { current: string | null }) {
  const { t } = useTranslation()
  if (nav.pinned.length === 0) return null
  return (
    <nav
      aria-label={t('leader.nav.pinned')}
      className="flex h-8 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-gray-200 bg-white px-4 dark:border-gray-700 dark:bg-gray-900 print:hidden"
    >
      <Pin className="h-3 w-3 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden="true" />
      {nav.pinned.map((key) => {
        const g = groupOf(groups, key)
        const Icon = g?.icon
        const on = key === current
        const label = labelOf(key)
        return (
          <span
            key={key}
            className={cn(
              'group flex h-6 shrink-0 items-center gap-1 rounded-md border pl-2 pr-1 text-xs',
              on
                ? 'border-blue-200 bg-blue-50 font-semibold text-gray-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-gray-100'
                : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700',
            )}
          >
            <button type="button" onClick={() => onOpen(key)} aria-current={on ? 'page' : undefined} className="flex items-center gap-1">
              {Icon && <Icon className={cn('h-3 w-3', on ? THEME_ICON_CLASS : 'text-gray-400 dark:text-gray-500')} aria-hidden="true" />}
              <span className="max-w-[12rem] truncate">{label}</span>
            </button>
            <button
              type="button"
              onClick={() => nav.togglePin(key)}
              title={t('leader.nav.pin_remove')}
              aria-label={`${t('leader.nav.pin_remove')}: ${label}`}
              className="flex h-4 w-4 items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:text-gray-500 dark:hover:bg-gray-600 dark:hover:text-gray-200"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )
      })}
      <span className="ml-auto shrink-0 pl-2 text-[11px] text-gray-500 dark:text-gray-400">
        {t('leader.nav.pinned_count', { count: nav.pinned.length, max: MAX_PINNED_DASHBOARDS })}
      </span>
    </nav>
  )
}

function SearchBox({ value, onChange, placeholder, onEnter, className }: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  onEnter?: () => void
  className?: string
}) {
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() }
    if (e.key === 'Escape') onChange('')
  }
  return (
    <label className={cn('flex items-center gap-2 rounded-md border border-gray-200 bg-white px-2 text-gray-500 focus-within:border-blue-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400', className)}>
      <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKey}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full min-w-0 bg-transparent py-1.5 text-sm text-gray-900 outline-none placeholder:text-gray-400 dark:text-gray-100 dark:placeholder:text-gray-500"
      />
    </label>
  )
}

// The second-tier side rail shown while a dashboard is open. Categories start
// collapsed; a dot marks the one holding the open dashboard.
export function DashboardRail({ groups, nav, labelOf, onOpen, onHome, current, headerAction }: CommonProps & {
  current: string
  onHome: () => void
  /** Icon-only control at the far right of the All Dashboards row (What Changed). */
  headerAction?: ReactNode
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const allOpen = groups.length > 0 && groups.every((g) => open.has(g.groupKey))
  const currentGroup = groupOf(groups, current)?.groupKey

  const hits = useMemo(() => {
    if (!query.trim()) return []
    return groups.flatMap((g) => g.tabs
      .filter((tt) => matches(labelOf(tt.key), t(g.groupKey), query))
      .map((tt) => ({ key: tt.key, group: g })))
  }, [groups, query, labelOf, t])

  const toggleGroup = (key: string) => setOpen((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })

  const row = (key: string) => {
    const on = key === current
    return (
      <div
        key={key}
        className={cn(
          'group flex items-center gap-1 rounded-md pl-8 pr-1 text-sm',
          on ? 'bg-blue-50 font-semibold text-gray-900 dark:bg-blue-950/40 dark:text-gray-100' : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
        )}
      >
        <button type="button" onClick={() => onOpen(key)} aria-current={on ? 'page' : undefined} className="min-w-0 flex-1 truncate py-1.5 text-left">
          {labelOf(key)}
        </button>
        <DashboardNavActions
          tabKey={key}
          nav={nav}
          size="sm"
          className={cn(!on && !nav.favorites.includes(key) && !nav.pinned.includes(key) && 'opacity-0 focus-within:opacity-100 group-hover:opacity-100')}
        />
      </div>
    )
  }

  return (
    <nav
      aria-label={t('leader.nav.rail')}
      className="hidden w-64 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900 md:flex print:hidden"
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onHome}
          className="flex items-center gap-1 rounded px-1 py-0.5 text-xs text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {t('leader.nav.all_dashboards')}
        </button>
        {headerAction && <div className="ml-auto flex">{headerAction}</div>}
      </div>
      <div className="mb-2 mt-1.5 flex items-center gap-1.5">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder={t('leader.nav.find')}
          onEnter={() => { if (hits[0]) { onOpen(hits[0].key); setQuery('') } }}
          className="flex-1"
        />
        <button
          type="button"
          onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.groupKey)))}
          title={allOpen ? t('leader.nav.collapse_all') : t('leader.nav.expand_all')}
          aria-label={allOpen ? t('leader.nav.collapse_all') : t('leader.nav.expand_all')}
          aria-pressed={allOpen}
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-md border',
            allOpen
              ? cn('border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/40', THEME_ICON_CLASS)
              : 'border-gray-200 bg-white text-gray-500 hover:text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:text-gray-100',
          )}
        >
          {allOpen ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
        </button>
      </div>

      {query.trim() ? (
        <>
          <div className="px-2 py-1 text-[11px] text-gray-500 dark:text-gray-400">{t('leader.nav.matches', { count: hits.length })}</div>
          {hits.length === 0 && <div className="px-2 py-2 text-sm text-gray-500 dark:text-gray-400">{t('leader.nav.no_matches')}</div>}
          {hits.map(({ key, group }) => {
            const Icon = group.icon
            return (
              <button
                key={key}
                type="button"
                onClick={() => { onOpen(key); setQuery('') }}
                className={cn('flex items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-800', key === current && 'bg-blue-50 dark:bg-blue-950/40')}
              >
                <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', THEME_ICON_CLASS)} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">{labelOf(key)}</span>
                  <span className="block text-[11px] text-gray-500 dark:text-gray-400">{t(group.groupKey)}</span>
                </span>
              </button>
            )
          })}
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 px-2 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
            <Star className="h-4 w-4 fill-current text-amber-500 dark:text-amber-400" aria-hidden="true" />
            {t('leader.nav.favorites')}
            <span className="ml-auto text-[11px] font-medium text-gray-500 dark:text-gray-400">{nav.favorites.length}</span>
          </div>
          {nav.favorites.length === 0
            ? <p className="px-2 pb-1 pl-8 text-xs text-gray-500 dark:text-gray-400">{t('leader.nav.no_favorites')}</p>
            : nav.favorites.map(row)}
          <div className="mx-1 my-1.5 h-px bg-gray-200 dark:bg-gray-700" />
          {groups.map((g) => {
            const Icon = g.icon
            const isOpen = open.has(g.groupKey)
            const holdsCurrent = g.groupKey === currentGroup
            return (
              <div key={g.groupKey}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(g.groupKey)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-semibold text-gray-900 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800"
                >
                  <Icon className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} aria-hidden="true" />
                  <span className="truncate">{t(g.groupKey)}</span>
                  {holdsCurrent && !isOpen && (
                    <span title={t('leader.nav.current_here')} className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400">
                      <span className="sr-only">{t('leader.nav.current_here')}</span>
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-1 text-[11px] font-medium text-gray-500 dark:text-gray-400">
                    {g.tabs.length}
                    {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  </span>
                </button>
                {isOpen && g.tabs.map((tt) => row(tt.key))}
              </div>
            )
          })}
        </>
      )}
    </nav>
  )
}

// The Dashboard home: search, Favorites, Recent and a card per category.
export function DashboardHome({ groups, nav, labelOf, onOpen, recent }: CommonProps & { recent: string[] }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const total = groups.reduce((n, g) => n + g.tabs.length, 0)
  const filtered = useMemo(() => groups
    .map((g) => ({ ...g, tabs: g.tabs.filter((tt) => matches(labelOf(tt.key), t(g.groupKey), query)) }))
    .filter((g) => g.tabs.length > 0), [groups, query, labelOf, t])
  const first = filtered[0]?.tabs[0]?.key

  const chip = (key: string, kind: 'fav' | 'recent') => (
    <button
      key={`${kind}-${key}`}
      type="button"
      onClick={() => onOpen(key)}
      className="flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-sm text-gray-800 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
    >
      {kind === 'fav'
        ? <Star className="h-3.5 w-3.5 fill-current text-amber-500 dark:text-amber-400" aria-hidden="true" />
        : <Clock className="h-3.5 w-3.5 text-gray-400 dark:text-gray-500" aria-hidden="true" />}
      {labelOf(key)}
    </button>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Home className={cn('h-5 w-5', THEME_ICON_CLASS)} aria-hidden="true" />
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{t('leader.nav.home_title')}</h2>
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder={t('leader.nav.search_placeholder', { count: total })}
          onEnter={() => { if (first) onOpen(first) }}
          className="ml-auto w-full sm:w-96"
        />
      </div>
      {!query.trim() && (nav.favorites.length > 0 || recent.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {nav.favorites.length > 0 && (
            <>
              <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">{t('leader.nav.favorites')}</span>
              {nav.favorites.map((k) => chip(k, 'fav'))}
            </>
          )}
          {recent.length > 0 && (
            <>
              <span className={cn('text-xs font-semibold text-gray-500 dark:text-gray-400', nav.favorites.length > 0 && 'sm:ml-4')}>{t('leader.nav.recent')}</span>
              {recent.map((k) => chip(k, 'recent'))}
            </>
          )}
        </div>
      )}
      {filtered.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">{t('leader.nav.no_matches')}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {filtered.map((g) => {
          const Icon = g.icon
          return (
            // v1.606.0: the hover is caught on this wrapper, which never moves;
            // only the card inside lifts (index.css, .dash-home-slot).
            <div key={g.groupKey} className="dash-home-slot flex rounded-lg" data-dash-motion={g.groupKey.split('.').pop()}>
              <section className="dash-home-card relative flex min-h-[8rem] flex-1 flex-col gap-0.5 overflow-hidden rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
                {/* A large, faint category icon behind the card, like App Health's
                    tiles; on hover it takes the theme color and moves. */}
                <Icon className="dash-home-wm pointer-events-none absolute -bottom-3 -right-3 h-24 w-24" aria-hidden="true" />
                <CardBar pad="sm" className="mb-1">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                    <Icon className={cn('h-4 w-4', THEME_ICON_CLASS)} aria-hidden="true" />
                    {t(g.groupKey)}
                  </h3>
                  <span className="text-xs font-medium text-gray-500 dark:text-gray-400">{g.tabs.length}</span>
                </CardBar>
                {g.tabs.map((tt) => (
                  <div key={tt.key} className="group relative flex items-center gap-1 rounded-md px-1 hover:bg-gray-50/80 dark:hover:bg-gray-800/80">
                    <button type="button" onClick={() => onOpen(tt.key)} className="min-w-0 flex-1 truncate py-1 text-left text-sm text-gray-700 dark:text-gray-300">
                      {labelOf(tt.key)}
                    </button>
                    <DashboardNavActions
                      tabKey={tt.key}
                      nav={nav}
                      size="sm"
                      className={cn(!nav.favorites.includes(tt.key) && !nav.pinned.includes(tt.key) && 'opacity-0 focus-within:opacity-100 group-hover:opacity-100')}
                    />
                  </div>
                ))}
              </section>
            </div>
          )
        })}
      </div>
    </div>
  )
}

