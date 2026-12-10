import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertCircle, ArrowLeft, BarChart3, ClipboardCheck, Eye, FlaskConical, GraduationCap, History, LayoutDashboard, ListChecks, PanelsTopLeft, Pencil, Plus,
  Presentation, Printer, Route, SquareKanban, StickyNote, Trash2, User, Users,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { useIsMobile } from '../../hooks/useIsMobile.js'
import { fiscalLabelOf, useFiscalConfig } from '../../hooks/useFiscalConfig.js'
import { Button, buttonVariants } from '../ui/button.js'
import { SingleSelect } from '../ui/single-select.js'
import { Spinner } from '../ui/spinner.js'
import { cn } from '../../lib/utils.js'
import { demoIsRunning, demoMetrics, demoNeedsReview, groupDemosByDate, previousQuarterBounds, recentDemos } from '../../../shared/demoBoard.js'
import type { DemoDetail, DemoHistory, DemoSummary } from '../../../shared/demoRecord.js'
import { EMPTY_DEMO_PROJECTS, type DemoProjects } from '../../../shared/demoProjects.js'
import { DemoBoard } from './DemoBoard.js'
import { DemoContextRail } from './DemoContextRail.js'
import { DemoMetricCards } from './DemoMetricCards.js'
import { DemoCoachingTab } from './DemoCoachingTab.js'
import { DemoReviewTab } from './DemoReviewTab.js'
import { DemoRunSheet } from './DemoRunSheet.js'
import { DemoSideList, type DemoListGroup } from './DemoSideList.js'
import { DemoHistoryTab, DemoLifecycleTab, DemoNotesTab, DemoOverviewTab, DemoProjectsTab, isDemoTab, type DemoTab } from './DemoTabs.js'
import { DemoStartButton } from './DemoStartButton.js'
import { CARD, DemoLivePill, DemoStatusPill, DemoAutoEndedMark, DemoTemplateMark, ERROR_BOX, ProductPill } from './demoUi.js'

// The Demos page (v1.495.0): the demos in a list on the left, the chosen demo
// in tabs in the middle and what it is for on the right. Leaders can switch to
// a board of their teams' demos. On a phone one pane shows at a time.

const METRICS_KEY = 'impactiq.demos.showMetrics'
const TOGGLE = 'inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors'
const TOGGLE_OFF = 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
const TOGGLE_ON = 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'

const TAB_ICON: Record<DemoTab, ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard, runsheet: ListChecks, lifecycle: Route, projects: FlaskConical, history: History, review: ClipboardCheck, coaching: GraduationCap, notes: StickyNote,
}
const TAB_ORDER: readonly DemoTab[] = ['overview', 'runsheet', 'lifecycle', 'projects', 'history', 'review', 'coaching', 'notes']

function readShowMetrics(): boolean {
  try { return window.localStorage.getItem(METRICS_KEY) !== '0' } catch { return true }
}

export function DemoWorkspace({ selectedId }: { selectedId: string | null }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const [search, setSearch] = useSearchParams()
  const [demos, setDemos] = useState<DemoSummary[] | null>(null)
  const [canSeeTeam, setCanSeeTeam] = useState(false)
  const [isLeader, setIsLeader] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [demo, setDemo] = useState<DemoDetail | null>(null)
  const [demoError, setDemoError] = useState<string | null>(null)
  const [history, setHistory] = useState<{ id: string; data: DemoHistory } | null>(null)
  const [projects, setProjects] = useState<{ id: string; data: DemoProjects } | null>(null)
  const [group, setGroup] = useState<DemoListGroup>('date')
  const [showMetrics, setShowMetrics] = useState(readShowMetrics)
  const [busy, setBusy] = useState(false)
  // Bumped when a follow-up is ticked in the rail, so the Review form starts again from what was saved.
  const [railSaves, setRailSaves] = useState(0)

  // The quarter card and the list's quarter group follow the fiscal calendar set in Admin.
  const fiscal = useFiscalConfig()
  // The list keeps this quarter and the one before it; the cards and the board still count every demo.
  const listed = useMemo(() => (demos ? recentDemos(demos, new Date(), fiscal) : null), [demos, fiscal])
  const board = isLeader && search.get('view') === 'board'
  const scope: 'mine' | 'team' = board || (canSeeTeam && search.get('scope') === 'team') ? 'team' : 'mine'
  const wantsTeam = search.get('scope') === 'team' || search.get('view') === 'board'
  const tabParam = search.get('tab')
  const tab: DemoTab = isDemoTab(tabParam) ? tabParam : 'overview'

  // The list. Asked for the team's demos straight away when the URL says so, so a shared link opens on the same view.
  const listScope = wantsTeam ? 'team' : 'mine'
  useEffect(() => {
    let cancelled = false
    setListError(null)
    void api.get<DemoSummary[]>(`/api/demos?scope=${listScope}`).then((res) => {
      if (cancelled) return
      if (!res.data) setListError(res.error ?? 'errors.network')
      setDemos(res.data ?? [])
      if (res.data) { setCanSeeTeam(res.meta['canSeeTeam'] === true); setIsLeader(res.meta['isLeader'] === true) }
    })
    return () => { cancelled = true }
  }, [listScope])

  // Bumped after a demo whose activity was deleted is linked to another, so its activity card is read again.
  const [detailReads, setDetailReads] = useState(0)
  useEffect(() => {
    setDemo(null)
    setDemoError(null)
    if (!selectedId) return
    let cancelled = false
    void api.get<DemoDetail>(`/api/demos/${encodeURIComponent(selectedId)}`).then((res) => {
      if (cancelled) return
      if (res.data) setDemo(res.data)
      else setDemoError(res.error ?? 'errors.network')
    })
    return () => { cancelled = true }
  }, [selectedId, detailReads])

  useEffect(() => {
    if (!selectedId || tab !== 'history') return
    let cancelled = false
    void api.get<DemoHistory>(`/api/demos/${encodeURIComponent(selectedId)}/history`).then((res) => {
      if (!cancelled) setHistory({ id: selectedId, data: res.data ?? { opportunity: null, account: null, groups: [] } })
    })
    return () => { cancelled = true }
  }, [selectedId, tab])

  useEffect(() => {
    if (!selectedId || tab !== 'projects') return
    let cancelled = false
    void api.get<DemoProjects>(`/api/demos/${encodeURIComponent(selectedId)}/projects`).then((res) => {
      if (!cancelled) setProjects({ id: selectedId, data: res.data ?? EMPTY_DEMO_PROJECTS })
    })
    return () => { cancelled = true }
  }, [selectedId, tab])

  const withParams = useCallback((change: Record<string, string | null>): string => {
    const next = new URLSearchParams(search)
    for (const [k, v] of Object.entries(change)) { if (v === null) next.delete(k); else next.set(k, v) }
    const s = next.toString()
    return s ? `?${s}` : ''
  }, [search])
  const hrefFor = useCallback((id: string) => `/demos/${id}${withParams({ view: null, tab: null })}`, [withParams])
  const setParams = (change: Record<string, string | null>) => {
    const next = new URLSearchParams(search)
    for (const [k, v] of Object.entries(change)) { if (v === null) next.delete(k); else next.set(k, v) }
    setSearch(next, { replace: true })
  }
  const setTab = (next: DemoTab) => setParams({ tab: next === 'overview' ? null : next })

  // On a wide screen the first demo opens by itself, so the middle pane is never empty.
  const firstId = useMemo(() => {
    if (!demos || demos.length === 0) return null
    const g = groupDemosByDate(listed ?? [], new Date(), fiscal)
    return (g.today[0] ?? g.week[0] ?? g.quarter[0]?.demos[0] ?? g.previous[0] ?? g.other[0])?.id ?? null
  }, [demos, listed, fiscal])
  useEffect(() => {
    if (selectedId || isMobile || board || !firstId) return
    navigate(hrefFor(firstId), { replace: true })
  }, [selectedId, isMobile, board, firstId, navigate, hrefFor])

  const onSaved = (saved: DemoSummary) => {
    setDemo((d) => (d && d.id === saved.id ? { ...d, ...saved } : d))
    setDemos((list) => (list ? list.map((d) => (d.id === saved.id ? saved : d)) : list))
  }

  const onRailSaved = (saved: DemoSummary) => { onSaved(saved); setRailSaves((n) => n + 1) }
  const onActivityLinked = (saved: DemoSummary) => { onSaved(saved); setDetailReads((n) => n + 1) }

  async function remove() {
    if (!demo || !window.confirm(t('demos.sheet.delete_confirm', { title: demo.title }))) return
    setBusy(true)
    setDemoError(null)
    const res = await api.delete<{ id: string }>(`/api/demos/${demo.id}`)
    setBusy(false)
    if (!res.data) { setDemoError(res.error ?? 'errors.network'); return }
    setDemos((list) => (list ? list.filter((d) => d.id !== demo.id) : list))
    navigate(`/demos${withParams({ tab: null })}`)
  }

  const toggleMetrics = (next: boolean) => {
    setShowMetrics(next)
    try { window.localStorage.setItem(METRICS_KEY, next ? '1' : '0') } catch { /* the choice just isn't remembered */ }
  }

  const reviewCount = demos ? demos.filter((d) => d.isOwner && demoNeedsReview(d)).length : 0
  const quarterLabel = fiscalLabelOf(new Date(), fiscal)
  const metrics = useMemo(() => demoMetrics(demos ?? [], new Date(), fiscal), [demos, fiscal])
  const viewToggle = (on: boolean, Icon: ComponentType<{ className?: string }>, label: string, change: Record<string, string | null>) => (
    <button type="button" onClick={() => setParams(change)} aria-pressed={on} title={label} aria-label={label} className={cn(TOGGLE, on ? TOGGLE_ON : TOGGLE_OFF)}>
      <Icon className="h-4 w-4" />
    </button>
  )

  const controls = (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {canSeeTeam && !board && (
        <SingleSelect
          label={t('demos.list.scope_label')}
          labelIcon={Eye}
          value={scope}
          onChange={(v) => setParams({ scope: v === 'team' ? 'team' : null })}
          options={[{ value: 'mine', label: t('demos.list.scope_mine'), icon: User }, { value: 'team', label: t('demos.list.scope_team'), icon: Users }]}
        />
      )}
      <label className="inline-flex cursor-pointer items-center gap-1.5 px-1 py-1 text-xs text-gray-700 dark:text-gray-300">
        <input type="checkbox" checked={showMetrics} onChange={(e) => toggleMetrics(e.target.checked)} className="h-3.5 w-3.5 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900" />
        <BarChart3 className="h-3.5 w-3.5" />{t('demos.metrics.show')}
      </label>
      <div className="ml-auto flex items-center gap-2">
        {isLeader && (
          <span className="inline-flex gap-1">
            {viewToggle(!board, PanelsTopLeft, t('demos.board.view_workspace'), { view: null })}
            {viewToggle(board, SquareKanban, t('demos.board.view_board'), { view: 'board' })}
          </span>
        )}
        <Link to="/demos/new" className={buttonVariants({ size: 'sm' })}><Plus className="h-3.5 w-3.5" />{t('demos.plan_a_demo')}</Link>
      </div>
    </div>
  )

  let middle: React.ReactNode
  if (demoError) middle = <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(demoError === 'errors.not_found' ? 'demos.not_found' : demoError, { defaultValue: demoError })}</span></div>
  else if (!selectedId) {
    middle = demos && demos.length === 0 ? null : (
      <div className={cn(CARD, 'flex flex-col items-center gap-2 py-10 text-center')}>
        <Presentation className="h-8 w-8 text-indigo-500 dark:text-indigo-400" />
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.workspace.pick')}</p>
      </div>
    )
  } else if (!demo) middle = <div className="flex justify-center p-10"><Spinner /></div>
  else {
    const needsReview = demo.isOwner && demoNeedsReview(demo)
    middle = (
      <div className="flex flex-col gap-3">
        <section className={cn(CARD, 'pb-0 print:hidden')}>
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="flex items-start gap-2 text-lg font-semibold text-gray-900 dark:text-gray-100">
                <Presentation className="mt-1 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="min-w-0 break-words">{demo.title}</span><span className="mt-1 inline-flex items-center gap-1"><DemoAutoEndedMark demo={demo} className="h-4 w-4" /><DemoTemplateMark demo={demo} className="h-4 w-4" /></span>
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {!demoIsRunning(demo) && <DemoStatusPill demo={demo} />}
                {!demo.isOwner && <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><User className="h-3 w-3" />{demo.ownerName}</span>}
                {demo.products.map((p) => <ProductPill key={p.id} product={p} />)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DemoLivePill demo={demo} large />
              {demo.isOwner && demo.plan.steps.length > 0 && <DemoStartButton demo={demo} />}
              <div className="flex items-center gap-0.5">
                <Button size="sm" variant="ghost" className="w-8 px-0" title={t('demos.sheet.print')} aria-label={t('demos.sheet.print')} onClick={() => { setTab('runsheet'); window.setTimeout(() => window.print(), 200) }}><Printer className="h-4 w-4" /></Button>
                {demo.isOwner && demo.status === 'planned' && <Link to={`/demos/${demo.id}/edit`} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'w-8 px-0')} title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="h-4 w-4" /></Link>}
                {demo.isOwner && <Button size="sm" variant="ghost" className="w-8 px-0" disabled={busy} title={t('common.delete')} aria-label={t('common.delete')} onClick={() => void remove()}><Trash2 className="h-4 w-4 text-red-600 dark:text-red-400" /></Button>}
              </div>
            </div>
          </div>
          <div role="tablist" aria-label={demo.title} className="-mx-1 mt-3 flex gap-1 overflow-x-auto">
            {TAB_ORDER.filter((key) => key !== 'coaching' || demo.isOwner || isLeader).map((key) => {
              const Icon = TAB_ICON[key]
              const flag = key === 'review' && needsReview
              return (
                <button
                  key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-sm transition-colors',
                    tab === key
                      ? 'border-indigo-600 font-semibold text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                      : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100',
                    flag && 'font-bold text-rose-700 dark:text-rose-400',
                  )}
                >
                  <Icon className="h-4 w-4" />{t(`demos.tabs.${key}`)}
                  {flag && <span className="h-2 w-2 rounded-full bg-rose-600" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        </section>
        <div role="tabpanel">
          {tab === 'overview' && <DemoOverviewTab demo={demo} onTab={setTab} />}
          {tab === 'runsheet' && <DemoRunSheet demo={demo} />}
          {tab === 'lifecycle' && <DemoLifecycleTab demo={demo} onTab={setTab} />}
          {tab === 'projects' && <DemoProjectsTab demo={demo} projects={projects && projects.id === demo.id ? projects.data : null} />}
          {tab === 'history' && <DemoHistoryTab history={history && history.id === demo.id ? history.data : null} hrefFor={hrefFor} />}
          {tab === 'review' && <DemoReviewTab key={railSaves} demo={demo} onSaved={onSaved} />}
          {tab === 'coaching' && <DemoCoachingTab demo={demo} />}
          {tab === 'notes' && <DemoNotesTab demo={demo} />}
        </div>
        <div className="xl:hidden"><DemoContextRail demo={demo} onReview={() => setTab('review')} onSaved={onRailSaved} onActivityLinked={onActivityLinked} /></div>
      </div>
    )
  }

  const list = demos && (
    <DemoSideList demos={listed ?? demos} selectedId={selectedId} scope={scope} group={scope === 'team' && group === 'review' ? 'date' : group} onGroup={setGroup} reviewCount={reviewCount} hrefFor={hrefFor} fiscal={fiscal} quarterLabel={quarterLabel} previousQuarterLabel={fiscalLabelOf(new Date(previousQuarterBounds(new Date(), fiscal).start), fiscal)} />
  )

  return (
    <div className="flex flex-col gap-3 md:h-full md:min-h-0 print:h-auto!">
      {controls}
      {showMetrics && demos && !(isMobile && selectedId) && <DemoMetricCards metrics={metrics} quarterLabel={quarterLabel} />}
      {listError && <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(listError, { defaultValue: listError })}</span></div>}
      {!demos ? <div className="flex justify-center p-10"><Spinner /></div>
        : board ? <DemoBoard demos={demos} hrefFor={hrefFor} />
        : isMobile ? (
          selectedId ? (
            <div className="flex flex-col gap-3">
              <Link to={`/demos${withParams({ tab: null })}`} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'self-start print:hidden')}><ArrowLeft className="h-3.5 w-3.5" />{t('demos.sheet.back')}</Link>
              {middle}
            </div>
          ) : list
        ) : (listed ?? demos).length === 0 && !selectedId ? (
          // Nothing to list: the list and its empty card take the full width, like other pages' empty states.
          <div className="md:min-h-0 md:flex-1 md:overflow-y-auto">{list}</div>
        ) : (
          <div className="grid gap-3 md:min-h-0 md:flex-1 md:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)_280px] print:block!">
            <aside className="pr-1 md:min-h-0 md:overflow-y-auto print:hidden">{list}</aside>
            <main className="pr-1 md:min-h-0 md:overflow-y-auto print:overflow-visible! print:pr-0">{middle}</main>
            {demo && !demoError && <aside className="hidden pr-1 xl:block xl:min-h-0 xl:overflow-y-auto print:hidden!"><DemoContextRail demo={demo} onReview={() => setTab('review')} onSaved={onRailSaved} onActivityLinked={onActivityLinked} /></aside>}
          </div>
        )}
    </div>
  )
}
