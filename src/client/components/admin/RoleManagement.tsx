import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, ChevronRight, CircleSlash, History, Lock, Minus, PieChart, RotateCcw, Save as SaveIcon, Search, ShieldCheck, Undo2, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { useDemosEnabled } from '../../store/demos.js'
import { clearCurrentUserCache } from '../../hooks/useCurrentUser.js'
import { THEME_BORDER, THEME_EDGE_TOP, THEME_SOFT, THEME_TEXT } from '../demos/plan/planUi.js'
import {
  ROLE_KEYS, allRolePages, appAdminOnlySections, areaLevel, areaPages, buildRoleSections, derivedParentGrants, grantKey, matchRoleAreas, visibleRoleSections,
  type AreaLevel, type RoleArea, type RoleKey, type RolePage,
} from '../../lib/roleAreas.js'
import { isDefaultGrant } from '../../../shared/rolePermissionDefaults.js'

// v1.563.0: Role Management as areas and levels. One row per area of the app
// (a sidebar page, a Dashboard category, an Admin category), built from the
// menus themselves (lib/roleAreas.ts). Each role's cell reads All, a count or
// None; clicking it opens the area's pages to pick one by one. Page keys, the
// API and the table behind it are unchanged.
// v1.566.0: a level that differs from what a new install gives the role
// (src/shared/rolePermissionDefaults.ts) carries a dot, and the role's header
// then offers Reset to default. With Demos off, the Demos rows are not drawn.

interface PermissionRow {
  role: RoleKey
  pageKey: string
  hasAccess: boolean
}

type Grants = Record<string, boolean>

function toGrants(rows: PermissionRow[]): Grants {
  const out: Grants = {}
  for (const r of rows) if (r.hasAccess) out[grantKey(r.role, r.pageKey)] = true
  return out
}

const GRID = 'grid grid-cols-[minmax(0,1fr)_repeat(4,minmax(4.5rem,9.5rem))] items-center'
const LEVEL_ICON: Record<AreaLevel, typeof Check> = { all: Check, some: PieChart, none: Minus }

interface OpenCell { areaId: string; role: RoleKey }

export function RoleManagement() {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const demosOn = useDemosEnabled()
  const allSections = useMemo(() => buildRoleSections(), [])
  // Every page, drawn or not: what a save sends.
  const allPages = useMemo(() => allRolePages(allSections), [allSections])
  const sections = useMemo(() => visibleRoleSections(allSections, demosOn), [allSections, demosOn])
  const pages = useMemo(() => allRolePages(sections), [sections])

  const [saved, setSaved] = useState<Grants>({})
  const [grants, setGrants] = useState<Grants>({})
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [openCell, setOpenCell] = useState<OpenCell | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const res = await api.get<PermissionRow[]>('/api/admin/role-permissions')
      if (cancelled) return
      if (res.error) setErr(res.error)
      const g = toGrants(res.data ?? [])
      setSaved(g)
      setGrants(g)
      setLoaded(true)
    })()
    return () => { cancelled = true }
  }, [])

  const label = (key: string): string => t(key, { context: crmCtx })
  const has = (role: RoleKey, pageKey: string): boolean => grants[grantKey(role, pageKey)] === true
  const wasOn = (role: RoleKey, pageKey: string): boolean => saved[grantKey(role, pageKey)] === true
  const pageChanged = (role: RoleKey, p: RolePage): boolean => has(role, p.key) !== wasOn(role, p.key)
  const offDefault = (role: RoleKey, p: RolePage): boolean => has(role, p.key) !== isDefaultGrant(role, p.key)

  const changeCount = useMemo(
    () => ROLE_KEYS.reduce((n, role) => n + allPages.filter((p) => (grants[grantKey(role, p.key)] === true) !== (saved[grantKey(role, p.key)] === true)).length, 0),
    [grants, saved, allPages],
  )
  const dirty = changeCount > 0

  // Leaving the app with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function setPages(role: RoleKey, list: RolePage[], on: boolean) {
    setJustSaved(false)
    setGrants((prev) => {
      const next = { ...prev }
      for (const p of list) {
        if (on) next[grantKey(role, p.key)] = true
        else delete next[grantKey(role, p.key)]
      }
      return next
    })
  }

  /** Puts the role's drawn pages back to what a new install gives it. Nothing is saved until Save. */
  function resetRole(role: RoleKey) {
    setJustSaved(false)
    setOpenCell(null)
    setGrants((prev) => {
      const next = { ...prev }
      for (const p of pages) {
        if (isDefaultGrant(role, p.key)) next[grantKey(role, p.key)] = true
        else delete next[grantKey(role, p.key)]
      }
      return next
    })
  }

  function discard() {
    setGrants(saved)
    setOpenCell(null)
    setErr(null)
  }

  async function save() {
    setSaving(true); setErr(null)
    const permissions: PermissionRow[] = []
    for (const role of ROLE_KEYS) {
      for (const p of allPages) permissions.push({ role, pageKey: p.key, hasAccess: has(role, p.key) })
      // The holding pages (Dashboard, Admin) follow what is granted inside them.
      const parents = derivedParentGrants(allSections, (k) => has(role, k))
      for (const [pageKey, hasAccess] of Object.entries(parents)) permissions.push({ role, pageKey, hasAccess })
    }
    const res = await api.put('/api/admin/role-permissions', { permissions })
    setSaving(false)
    if (res.error) { setErr(res.error); return }
    setSaved(grants)
    setJustSaved(true)
    clearCurrentUserCache()
  }

  const matches = useMemo(
    () => matchRoleAreas(sections, query, (k) => t(k, { context: crmCtx })),
    [sections, query, t, crmCtx],
  )

  if (!loaded) return <div className="flex justify-center py-8"><Spinner className="h-5 w-5" /></div>

  const total = pages.length
  const lockedNames = appAdminOnlySections().map((s) => label(`admin.sections.${s}`)).join(', ')

  function levelText(level: AreaLevel, granted: number, count: number): string {
    if (level === 'all') return t('admin.role_mgmt.level_all')
    if (level === 'none') return t('admin.role_mgmt.level_none')
    return t('admin.role_mgmt.level_some', { granted, total: count })
  }

  function areaNote(a: RoleArea): string {
    const parts: string[] = []
    if (a.noteKey) parts.push(t(a.noteKey, { count: a.noteCount }))
    else {
      const count = areaPages(a).length
      if (count > 1) parts.push(t('admin.role_mgmt.note_pages', { count }))
    }
    const also = a.pages.length === 1 ? a.pages[0]!.alsoLabelKeys : []
    if (also.length > 0) parts.push(t('admin.role_mgmt.also_opens', { pages: also.map(label).join(', ') }))
    if (a.needsHistory) parts.push(t('admin.role_mgmt.needs_history'))
    return parts.join(' · ')
  }

  function renderArea(a: RoleArea, depth: number) {
    if (matches && !matches.has(a.id)) return null
    const list = areaPages(a)
    const Icon = a.icon
    const hasChildren = a.children.length > 0
    const isOpen = hasChildren && (matches ? true : expanded[a.id] === true)
    const note = areaNote(a)
    return (
      <Fragment key={a.id}>
        <div className={cn(GRID, 'min-h-[2.75rem] border-t border-gray-100 dark:border-gray-800')}>
          <div className={cn('flex min-w-0 items-center gap-2 py-2 pr-2', depth === 0 ? 'pl-3' : 'pl-10')}>
            {hasChildren ? (
              <button
                type="button"
                onClick={() => setExpanded((prev) => ({ ...prev, [a.id]: !isOpen }))}
                aria-expanded={isOpen}
                aria-label={t(isOpen ? 'admin.role_mgmt.hide_categories' : 'admin.role_mgmt.show_categories')}
                title={t(isOpen ? 'admin.role_mgmt.hide_categories' : 'admin.role_mgmt.show_categories')}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
              >
                {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
            ) : depth === 0 && <span className="w-6 shrink-0" />}
            <Icon className={cn('h-4 w-4 shrink-0', depth === 0 ? THEME_TEXT : 'text-gray-400 dark:text-gray-500')} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className={cn('text-sm text-gray-900 dark:text-gray-100', depth === 0 && 'font-semibold')}>{label(a.labelKey)}</span>
              </div>
              {note && (
                <div className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                  {a.needsHistory && <History className="h-3 w-3 shrink-0" />}
                  <span>{note}</span>
                </div>
              )}
            </div>
          </div>
          {ROLE_KEYS.map((role) => {
            const granted = list.filter((p) => has(role, p.key)).length
            const level = areaLevel(granted, list.length)
            const changed = list.some((p) => pageChanged(role, p))
            const moved = list.some((p) => offDefault(role, p))
            const text = levelText(level, granted, list.length)
            const LevelIcon = LEVEL_ICON[level]
            const single = list.length === 1
            const active = openCell?.areaId === a.id && openCell.role === role
            return (
              <div key={role} className="flex justify-center px-1 py-1.5">
                <LevelChip
                  level={level}
                  changed={changed}
                  active={active}
                  offDefaultLabel={moved ? t('admin.role_mgmt.changed_from_default') : null}
                  ariaLabel={t('admin.role_mgmt.cell_aria', { area: label(a.labelKey), role: t(`admin.users.role_${role}`), level: text })}
                  pressed={single ? level === 'all' : undefined}
                  onClick={() => {
                    if (single) setPages(role, list, level !== 'all')
                    else setOpenCell(active ? null : { areaId: a.id, role })
                  }}
                  popover={active && !single ? (
                    <PagePicker
                      title={t('admin.role_mgmt.pick_title', { area: label(a.labelKey), role: t(`admin.users.role_${role}`) })}
                      area={a}
                      label={label}
                      isOn={(p) => has(role, p.key)}
                      isChanged={(p) => pageChanged(role, p)}
                      isOffDefault={(p) => offDefault(role, p)}
                      onToggle={(p, on) => setPages(role, [p], on)}
                      onAll={(on) => setPages(role, list, on)}
                      onClose={() => setOpenCell(null)}
                    />
                  ) : null}
                  onClose={() => setOpenCell(null)}
                >
                  <LevelIcon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{text}</span>
                </LevelChip>
              </div>
            )
          })}
          <div className="flex items-center justify-center gap-1 px-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
            <Check className="h-3 w-3" />{t('admin.role_mgmt.level_all')}
          </div>
        </div>
        {isOpen && a.children.map((c) => renderArea(c, depth + 1))}
      </Fragment>
    )
  }

  const visibleSections = sections
    .map((s) => ({ ...s, areas: s.areas.filter((a) => !matches || matches.has(a.id)) }))
    .filter((s) => s.areas.length > 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('admin.role_mgmt.intro')}</span>
        </div>
        <label className="flex h-9 w-full items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-500 sm:w-64 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-400">
          <Search className="h-4 w-4 shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('admin.role_mgmt.search_placeholder')}
            aria-label={t('admin.role_mgmt.search_placeholder')}
            className="w-full bg-transparent text-gray-900 outline-none placeholder:text-gray-400 dark:text-gray-100 dark:placeholder:text-gray-500"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label={t('common.clear')} title={t('common.clear')} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
      </div>

      <div className="overflow-x-auto">
        <div className={cn('min-w-[46rem] rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900', THEME_EDGE_TOP)}>
          <div className={cn(GRID, 'items-stretch')}>
            <div className="flex flex-col justify-center px-3 py-3">
              <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.role_mgmt.col_area')}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">{t('admin.role_mgmt.col_area_hint')}</div>
            </div>
            {ROLE_KEYS.map((role) => {
              const granted = pages.filter((p) => has(role, p.key)).length
              const movedCount = pages.filter((p) => offDefault(role, p)).length
              return (
                <div key={role} className="flex flex-col items-center gap-1 border-l border-gray-100 px-2 py-3 text-center dark:border-gray-800">
                  <div className="text-sm font-bold text-gray-900 dark:text-gray-100">{t(`admin.users.role_${role}`)}</div>
                  <div className="h-1.5 w-full max-w-[7rem] overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                    <div className="h-full rounded-full bg-[var(--color-primary-light,#2563eb)] dark:bg-[var(--color-primary-dark,#3b82f6)]" style={{ width: `${total > 0 ? Math.round((granted / total) * 100) : 0}%` }} />
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">{t('admin.role_mgmt.role_count', { granted, total })}</div>
                  {movedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => resetRole(role)}
                      title={t('admin.role_mgmt.reset_default_hint', { count: movedCount, role: t(`admin.users.role_${role}`) })}
                      className="inline-flex items-center gap-1 rounded-full border border-violet-300 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 hover:bg-violet-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-violet-500/60 dark:bg-violet-950/40 dark:text-violet-300 dark:hover:bg-violet-900/40"
                    >
                      <RotateCcw className="h-3 w-3" />{t('admin.role_mgmt.reset_default')}
                    </button>
                  )}
                </div>
              )
            })}
            <div className="flex flex-col items-center gap-1 border-l border-gray-100 px-2 py-3 text-center dark:border-gray-800">
              <div className="text-sm font-bold text-gray-900 dark:text-gray-100">{t('admin.users.role_admin')}</div>
              <div className="h-1.5 w-full max-w-[7rem] rounded-full bg-amber-500 dark:bg-amber-400" />
              <div className="text-xs text-amber-700 dark:text-amber-400">{t('admin.role_mgmt.app_admin_always')}</div>
            </div>
          </div>

          {visibleSections.map((s) => (
            <Fragment key={s.key}>
              <div className="border-t border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-600 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-300">
                {t(s.labelKey)}
              </div>
              {s.areas.map((a) => renderArea(a, 0))}
            </Fragment>
          ))}
          {visibleSections.length === 0 && (
            <div className="border-t border-gray-200 px-3 py-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
              {t('admin.role_mgmt.no_match', { query: query.trim() })}
            </div>
          )}
        </div>
      </div>

      {lockedNames && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
            <Lock className="h-3 w-3" />{t('admin.role_mgmt.locked_label')}
          </span>
          <span className="min-w-0">{t('admin.role_mgmt.locked_text', { pages: lockedNames })}</span>
        </div>
      )}

      {!demosOn && (
        <p className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <CircleSlash className="h-3.5 w-3.5 shrink-0" />{t('admin.role_mgmt.demos_hidden')}
        </p>
      )}

      {err && <p className="text-xs text-red-600 dark:text-red-400">{t(err, { defaultValue: err })}</p>}

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2.5 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] dark:border-gray-700 dark:bg-gray-900">
        <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
          {dirty ? (
            <>
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
              <span>{t('admin.role_mgmt.unsaved', { count: changeCount })}</span>
            </>
          ) : justSaved ? (
            <span className="flex items-center gap-1.5 text-green-700 dark:text-green-400"><Check className="h-4 w-4" />{t('common.saved')}</span>
          ) : (
            <span className="text-gray-500 dark:text-gray-400">{t('admin.role_mgmt.no_changes')}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={discard} disabled={!dirty || saving}>
            <Undo2 className="h-3.5 w-3.5" />{t('admin.role_mgmt.discard')}
          </Button>
          <Button size="sm" onClick={save} disabled={!dirty || saving}>
            {saving ? <Spinner className="h-3 w-3" /> : <SaveIcon className="h-3.5 w-3.5" />}{t('common.save')}
          </Button>
        </div>
      </div>
    </div>
  )
}

const LEVEL_CLASS: Record<AreaLevel, string> = {
  all: cn('border', THEME_BORDER, THEME_SOFT, THEME_TEXT),
  some: 'border border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-500/70 dark:bg-amber-950/40 dark:text-amber-300',
  none: 'border border-dashed border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400',
}

/** One role's level for one area. Its page picker opens in a portal so no scroll container clips it. */
function LevelChip({ level, changed, active, offDefaultLabel, ariaLabel, pressed, onClick, popover, onClose, children }: {
  level: AreaLevel
  changed: boolean
  active: boolean
  /** Set when the level differs from a new install's: the text for the dot. */
  offDefaultLabel: string | null
  ariaLabel: string
  pressed?: boolean
  onClick: () => void
  popover: React.ReactNode
  onClose: () => void
  children: React.ReactNode
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    if (!active || !btnRef.current) { setPos(null); return }
    const b = btnRef.current.getBoundingClientRect()
    const width = 320
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, b.left + b.width / 2 - width / 2))
    setPos({ top: b.bottom + 4, left })
  }, [active])

  // Once drawn, keep the whole popover inside the window: above the chip when
  // it does not fit below, else pulled up to the window's lower edge.
  useLayoutEffect(() => {
    if (!pos || !btnRef.current || !popRef.current) return
    const b = btnRef.current.getBoundingClientRect()
    const height = popRef.current.getBoundingClientRect().height
    let top = b.bottom + 4
    if (top + height > window.innerHeight - 8) {
      top = b.top - height - 4 >= 8 ? b.top - height - 4 : Math.max(8, window.innerHeight - height - 8)
    }
    if (Math.abs(top - pos.top) > 0.5) setPos({ top, left: pos.left })
  }, [pos])

  useEffect(() => {
    if (!active) return
    function onDoc(e: MouseEvent) {
      const target = e.target as Node
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return
      onClose()
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    function onScroll(e: Event) {
      if (popRef.current?.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [active, onClose])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={onClick}
        aria-label={offDefaultLabel ? `${ariaLabel} (${offDefaultLabel})` : ariaLabel}
        aria-pressed={pressed}
        aria-haspopup={pressed === undefined ? 'dialog' : undefined}
        aria-expanded={pressed === undefined ? active : undefined}
        title={offDefaultLabel ? `${ariaLabel} (${offDefaultLabel})` : ariaLabel}
        className={cn(
          'relative inline-flex h-7 w-full max-w-[6.5rem] items-center justify-center gap-1 rounded-full px-2 text-xs font-semibold transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:brightness-125',
          LEVEL_CLASS[level],
          changed && 'ring-2 ring-amber-500 ring-offset-1 ring-offset-white dark:ring-offset-gray-900',
        )}
      >
        {children}
        {offDefaultLabel && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-violet-500 ring-2 ring-white dark:bg-violet-400 dark:ring-gray-900" />}
      </button>
      {active && pos && popover && createPortal(
        <div ref={popRef} className="fixed z-[100] w-80" style={{ top: pos.top, left: pos.left }}>{popover}</div>,
        document.body,
      )}
    </>
  )
}

/** The pages of one area for one role: tick them one by one, or all / none at once. */
function PagePicker({ title, area, label, isOn, isChanged, isOffDefault, onToggle, onAll, onClose }: {
  title: string
  area: RoleArea
  label: (key: string) => string
  isOn: (p: RolePage) => boolean
  isChanged: (p: RolePage) => boolean
  isOffDefault: (p: RolePage) => boolean
  onToggle: (p: RolePage, on: boolean) => void
  onAll: (on: boolean) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const groups: { id: string; labelKey: string | null; pages: RolePage[] }[] = area.children.length > 0
    ? area.children.map((c) => ({ id: c.id, labelKey: c.labelKey, pages: areaPages(c) }))
    : [{ id: area.id, labelKey: null, pages: area.pages }]
  return (
    <div role="dialog" aria-label={title} className="rounded-lg border border-gray-200 bg-white shadow-xl dark:border-gray-600 dark:bg-gray-800">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
        <span className="min-w-0 truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</span>
        <button type="button" onClick={onClose} aria-label={t('common.close')} title={t('common.close')} className="shrink-0 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-1.5 dark:border-gray-700">
        <button type="button" onClick={() => onAll(true)} className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-700', THEME_TEXT)}>
          <Check className="h-3 w-3" />{t('admin.role_mgmt.level_all')}
        </button>
        <button type="button" onClick={() => onAll(false)} className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-700', THEME_TEXT)}>
          <Minus className="h-3 w-3" />{t('admin.role_mgmt.level_none')}
        </button>
      </div>
      <div className="max-h-[min(20rem,calc(100vh-12rem))] overflow-y-auto py-1">
        {groups.map((g) => (
          <div key={g.id}>
            {g.labelKey && <div className="px-3 pb-0.5 pt-2 text-xs font-semibold text-gray-500 dark:text-gray-400">{label(g.labelKey)}</div>}
            {g.pages.map((p) => (
              <label key={p.key} className={cn('flex cursor-pointer items-start gap-2 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/60', isChanged(p) && 'bg-amber-50 dark:bg-amber-950/30')}>
                <input
                  type="checkbox"
                  checked={isOn(p)}
                  onChange={(e) => onToggle(p, e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--color-primary-light,#2563eb)] dark:accent-[var(--color-primary-dark,#3b82f6)]"
                />
                <span className="min-w-0 flex-1">
                  <span>{label(p.labelKey)}</span>
                  {p.alsoLabelKeys.length > 0 && (
                    <span className="block text-xs text-gray-500 dark:text-gray-400">{t('admin.role_mgmt.also_opens', { pages: p.alsoLabelKeys.map(label).join(', ') })}</span>
                  )}
                </span>
                {isOffDefault(p) && (
                  <span title={t('admin.role_mgmt.changed_from_default')} aria-label={t('admin.role_mgmt.changed_from_default')} className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-violet-500 dark:bg-violet-400" />
                )}
              </label>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
