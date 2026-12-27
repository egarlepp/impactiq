import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, BarChart3, Eye, PanelsTopLeft, Plus, Presentation, SquareKanban, User, Users } from 'lucide-react'
import { api } from '../../lib/api.js'
import { useIsMobile } from '../../hooks/useIsMobile.js'
import { fiscalLabelOf, useFiscalConfig } from '../../hooks/useFiscalConfig.js'
import { buttonVariants } from '../ui/button.js'
import { SingleSelect } from '../ui/single-select.js'
import { Spinner } from '../ui/spinner.js'
import { cn } from '../../lib/utils.js'
import { demoMetrics, demoNeedsReview, firstDemoByDate, nextQuarterBounds, previousQuarterBounds } from '../../../shared/demoBoard.js'
import type { DemoDetail, DemoHistory, DemoSummary } from '../../../shared/demoRecord.js'
import { EMPTY_DEMO_PROJECTS, type DemoProjects } from '../../../shared/demoProjects.js'
import { DemoBoard } from './DemoBoard.js'
import { DemoContextRail } from './DemoContextRail.js'
import { DemoHeader } from './DemoHeader.js'
import { DemoMetricCards } from './DemoMetricCards.js'
import { DemoCoachingTab } from './DemoCoachingTab.js'
import { DemoReviewTab } from './DemoReviewTab.js'
import { DemoRunSheet } from './DemoRunSheet.js'
import { DemoSideList, type DemoListGroup } from './DemoSideList.js'
import { DemoHistoryTab, DemoLifecycleTab, DemoNotesTab, DemoOverviewTab, DemoProjectsTab, isDemoTab, type DemoTab } from './DemoTabs.js'
import { CARD, ERROR_BOX } from './demoUi.js'

// The Demos page (v1.495.0): the demos in a list on the left, the chosen demo
// in tabs in the middle and what it is for on the right. Leaders can switch to
// a board of their teams' demos. On a phone one pane shows at a time.

const METRICS_KEY = 'impactiq.demos.showMetrics'
const TOGGLE = 'inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors'
const TOGGLE_OFF = 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
const TOGGLE_ON = 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'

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
  const firstId = useMemo(() => (demos ? firstDemoByDate(demos, new Date(), fiscal)?.id ?? null : null), [demos, fiscal])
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
        <DemoHeader
          demo={demo} tab={tab} onTab={setTab} needsReview={needsReview} showCoaching={demo.isOwner || isLeader} busy={busy}
          onPrint={() => { setTab('runsheet'); window.setTimeout(() => window.print(), 200) }} onDelete={() => void remove()}
        />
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
    <DemoSideList demos={demos} selectedId={selectedId} scope={scope} group={scope === 'team' && group === 'review' ? 'date' : group} onGroup={setGroup} reviewCount={reviewCount} hrefFor={hrefFor} fiscal={fiscal} quarterLabel={quarterLabel} nextQuarterLabel={fiscalLabelOf(new Date(nextQuarterBounds(new Date(), fiscal).start), fiscal)} previousQuarterLabel={fiscalLabelOf(new Date(previousQuarterBounds(new Date(), fiscal).start), fiscal)} />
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
        ) : demos.length === 0 && !selectedId ? (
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
