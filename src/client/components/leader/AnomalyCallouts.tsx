import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import {
  AlertTriangle, ArrowUpRight, Building2, Briefcase, CheckCircle2, ChevronDown, ChevronRight, Clock, FilePen, GraduationCap, Hourglass,
  Info, Loader2, MonitorPlay, Package, PowerOff, Radar, RefreshCw, SlidersHorizontal, Sparkles, Tag, UserRound, Users, X, XCircle,
} from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { THEME_ICON_CLASS } from './dashboardUi.js'
import { cn } from '../../lib/utils.js'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { InfoPopover } from '../ui/info-popover.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { Button } from '../ui/button.js'
import { demoBriefLanguage } from '../../../shared/demoBrief.js'
import { findingKey, type WhatChangedSummaryView } from '../../../shared/whatChangedSummary.js'
import { DEFAULT_WHAT_CHANGED, type WhatChangedCheck, type WhatChangedSummary } from '../../../shared/whatChanged.js'

// v1.220.0: anomaly callouts on the leader dashboards. v1.603.0: a card on
// the Dashboard home; inside a dashboard, a panel under the page header opened
// from the side rail (closed by default), so it never reads as part of one
// dashboard.
//
// The dashboards answer the questions a leader already knows to ask. This
// answers the one they don't — "is anything off this week?" — without making
// them sweep thirteen tabs looking for it.
//
// On the home, collapsed state is remembered per browser, and the card
// stays mounted even with nothing to report. Both are deliberate: a panel
// that only appears when it has something to say trains people to not look
// for it, and "nothing unusual" is genuinely useful information on a Monday.

type Severity = 'high' | 'medium' | 'low'
type SubjectType = 'account' | 'opportunity' | 'user' | 'activity_type' | 'team' | 'skill'

interface Anomaly {
  code: string
  severity: Severity
  subjectType: SubjectType
  subjectId: string | null
  subjectName: string | null
  params: Record<string, string | number>
  magnitude: number
}

interface AnomalyPayload {
  weekStart: string
  weekEnd: string
  baselineWeeks: number
  baselineWeeksWithData: number
  anomalies: Anomaly[]
  suppressed: number
  insufficientHistory: boolean
  settings: WhatChangedSummary
  /** v1.617.0: the saved AI summary; null when there is none and none can be asked for. */
  summary?: WhatChangedSummaryView | null
}

const STORAGE_KEY = 'leader.anomalies.collapsed'

const SUBJECT_ICON: Record<SubjectType, typeof Building2> = {
  account: Building2,
  opportunity: Briefcase,
  user: UserRound,
  activity_type: Tag,
  team: Users,
  skill: GraduationCap,
}

export interface AnomalyState {
  teamId: string | null
  productCount: number
  data: AnomalyPayload | null
  loading: boolean
  setSummary: (teamId: string, summary: WhatChangedSummaryView) => void
}

/**
 * Loads the "What changed" findings for a team scope. The panel only follows
 * the team picker and the Products filter: never the open dashboard, its date
 * range or its other filters (see services/dashboards/anomalies.ts).
 */
export function useAnomalies(teamId: string | null, productIds: string[]): AnomalyState {
  const [data, setData] = useState<AnomalyPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const productKey = productIds.slice().sort().join(',')
  useEffect(() => {
    if (!teamId) { setData(null); return }
    let cancelled = false
    setLoading(true)
    const qs = new URLSearchParams({ teamId })
    if (productKey) qs.set('productIds', productKey)
    void api.get<AnomalyPayload>(`/api/dashboards/anomalies?${qs.toString()}`)
      .then((res) => { if (!cancelled) setData(res.data ?? null) })
      .catch(() => { if (!cancelled) setData(null) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [teamId, productKey])
  // A summary that arrives after the team changed belongs to the other team.
  const shown = useRef(teamId)
  useEffect(() => { shown.current = teamId }, [teamId])
  const setSummary = useCallback((forTeam: string, summary: WhatChangedSummaryView) => {
    if (shown.current === forTeam) setData((d) => d && { ...d, summary })
  }, [])
  return { teamId, productCount: productIds.length, data, loading, setSummary }
}

function highestSeverity(data: AnomalyPayload | null): Severity | null {
  return data?.anomalies[0]?.severity ?? null
}

/** Count / "nothing unusual" pill plus the window, shared by both layouts. */
function AnomalySummary({ state }: { state: AnomalyState }) {
  const { t } = useTranslation()
  const { data, loading } = state
  const count = data?.anomalies.length ?? 0
  const highest = highestSeverity(data)
  return (
    <>
      {loading ? (
        <span className="text-xs text-gray-400 dark:text-gray-500">{t('leader.anomalies.loading')}</span>
      ) : count > 0 ? (
        <span className={cn(
          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
          highest === 'high'
            ? 'bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300'
            : highest === 'medium'
            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
            : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
        )}>
          <AlertTriangle className="h-3 w-3" />
          {t('leader.anomalies.count', { count })}
        </span>
      ) : data ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-medium text-green-800 dark:bg-green-950/50 dark:text-green-300">
          <CheckCircle2 className="h-3 w-3" />
          {t('leader.anomalies.none_badge')}
        </span>
      ) : null}
      {state.productCount > 0 && (
        // The Products filter is set on a dashboard's filter row but also
        // narrows this panel, so say so wherever the panel is shown.
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
          <Package className="h-3 w-3" />
          {t('leader.anomalies.products_note', { count: state.productCount })}
        </span>
      )}
      {data && (
        <span className="ml-auto hidden shrink-0 text-[11px] text-gray-400 sm:block dark:text-gray-500">
          {t('leader.anomalies.window', {
            // weekStart/weekEnd are plain 'yyyy-MM-dd' calendar dates; parseISO
            // reads them as local dates so the label can't shift a day.
            start: format(parseISO(data.weekStart), 'MMM d'),
            end: format(parseISO(data.weekEnd), 'MMM d'),
            weeks: data.baselineWeeks,
          })}
        </span>
      )}
    </>
  )
}

/** v1.617.0: the AI summary above the findings. Each sentence links to the findings it restates. */
function AnomalyAiSummary({ state, onPoint }: { state: AnomalyState; onPoint: (key: string) => void }) {
  const { t, i18n } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setBusy(false); setError(null) }, [state.teamId])
  const view = state.data?.summary
  if (!view || !state.data) return null
  const keys = state.data.anomalies.map(findingKey)
  const canAsk = view.canWrite || view.blockedReason !== null

  async function write() {
    const teamId = state.teamId
    if (!teamId) return
    setBusy(true); setError(null)
    const res = await api.post<WhatChangedSummaryView>('/api/dashboards/anomalies/summary', { teamId, language: demoBriefLanguage(i18n.language) })
    setBusy(false)
    if (res.data) state.setSummary(teamId, res.data)
    else setError(res.error ?? 'errors.dashboards.summary_failed')
  }

  return (
    <div className="mb-2 flex flex-col gap-1.5 border-b border-gray-200 pb-2 dark:border-gray-800">
      {view.summary && (
        <>
          <p className="text-sm leading-relaxed text-gray-900 dark:text-gray-100">
            {view.summary.sentences.map((s, i) => (
              <span key={i}>
                {s.text}
                {s.findings.map((k) => {
                  const at = keys.indexOf(k)
                  if (at < 0) return null
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => onPoint(k)}
                      title={t('leader.anomalies.summary.point', { n: at + 1 })}
                      aria-label={t('leader.anomalies.summary.point', { n: at + 1 })}
                      className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-gray-200 px-1 align-text-top text-[10px] font-medium text-gray-700 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                    >
                      {at + 1}
                    </button>
                  )
                })}{' '}
              </span>
            ))}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-gray-500 dark:text-gray-400">
            <span className="inline-flex items-center gap-1"><Sparkles className="h-3 w-3" />{t('leader.anomalies.summary.by_ai', { when: format(parseISO(view.summary.writtenAt), 'MMM d') })}</span>
            {view.peopleLeftOut > 0 && <span>{t('leader.anomalies.summary.people_left_out')}</span>}
          </p>
          {view.summary.outdated && (
            <p className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3 shrink-0" />{t('leader.anomalies.summary.outdated')}
            </p>
          )}
        </>
      )}
      {canAsk && (
        <span title={view.blockedReason ? t(`activity.form.draft_blocked.${view.blockedReason}`) : t('leader.anomalies.summary.tip')} className="self-start">
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={busy || !view.canWrite} onClick={() => void write()}>
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : view.summary ? <RefreshCw className="mr-1 h-3.5 w-3.5" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}
            {busy ? t('leader.anomalies.summary.busy') : view.summary ? t('leader.anomalies.summary.rewrite') : t('leader.anomalies.summary.write')}
          </Button>
        </span>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
          <XCircle className="h-3.5 w-3.5 shrink-0" />{t(error)}
        </p>
      )}
    </div>
  )
}

function AnomalyFindings({ state }: { state: AnomalyState }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const [pointed, setPointed] = useState<string | null>(null)
  const { data } = state
  if (!data) return null
  const numbered = !!data.summary?.summary
  return (
    <>
      <AnomalyAiSummary state={state} onPoint={setPointed} />
      {data.insufficientHistory && (
        // Say this rather than silently running fewer checks — otherwise a
        // new team sees an empty panel and concludes everything is fine.
        <p className="mb-2 flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t('leader.anomalies.insufficient_history', { weeks: data.baselineWeeksWithData, context: crmCtx })}
        </p>
      )}
      {data.anomalies.length === 0 ? (
        <p className="flex items-center gap-1.5 py-1 text-xs text-gray-500 dark:text-gray-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
          {t('leader.anomalies.none', { context: crmCtx })}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {data.anomalies.map((a, i) => (
            <AnomalyRow key={`${a.code}-${a.subjectId ?? a.subjectName ?? i}`} a={a} n={numbered ? i + 1 : null} pointed={pointed === findingKey(a)} />
          ))}
        </ul>
      )}
      {data.suppressed > 0 && (
        <p className="mt-1.5 text-[11px] text-gray-400 dark:text-gray-500">
          {t('leader.anomalies.suppressed', { count: data.suppressed })}
        </p>
      )}
    </>
  )
}

/** The card on the Dashboard home, collapsible, open state kept per browser. */
export function AnomalyCallouts({ state }: { state: AnomalyState }) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(STORAGE_KEY) === '1' } catch { return false }
  })

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0') } catch { /* ignore */ }
  }, [collapsed])

  if (!state.teamId) return null
  const { data } = state

  return (
    <div className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      {/* The header is a row, not one big button: the help popover needs its
          own trigger, and a <button> can't nest inside a <button>. */}
      <CardBar pad="none" active={!collapsed} className="flex-nowrap justify-start gap-2 px-3">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          {collapsed
            ? <ChevronRight className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
            : <ChevronDown className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />}
          <Radar className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} />
          <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {t('leader.anomalies.title')}
          </span>
        </button>
        <AnomalyHelp settings={data?.settings} />
        <AnomalySummary state={state} />
      </CardBar>

      {!collapsed && data && (
        <div className="border-t border-gray-100 px-3 py-2 dark:border-gray-800">
          <AnomalyFindings state={state} />
        </div>
      )}
    </div>
  )
}

/**
 * Inside a dashboard the panel opens from the side rail's toggle and sits
 * right under the page header, pushing the page down. It is not part of any
 * one dashboard, so it never sits among a dashboard's filters.
 */
export function AnomalyHeaderPanel({ state, onClose }: { state: AnomalyState; onClose: () => void }) {
  const { t } = useTranslation()
  if (!state.teamId) return null
  return (
    <section
      id="dashboard-what-changed"
      aria-label={t('leader.anomalies.title')}
      className="shrink-0 border-b border-gray-200 bg-gray-50 px-3 py-2 md:px-6 dark:border-gray-700 dark:bg-gray-900/60 print:hidden"
    >
      <div className="flex w-full items-center gap-2">
        <Radar className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} aria-hidden="true" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('leader.anomalies.title')}</h2>
        <AnomalyHelp settings={state.data?.settings} />
        <AnomalySummary state={state} />
        <button
          type="button"
          onClick={onClose}
          title={t('leader.anomalies.hide')}
          aria-label={t('leader.anomalies.hide')}
          className={cn(
            'flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-200 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100',
            !state.data && 'ml-auto',
          )}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {state.data && (
        <div className="mt-1.5 max-h-60 overflow-y-auto pl-6">
          <AnomalyFindings state={state} />
        </div>
      )}
    </section>
  )
}

/**
 * Icon-only toggle for the header panel. A dot in the severity color shows
 * there is something to look at while the panel is closed.
 */
export function AnomalyToggle({ state, open, onToggle, className }: {
  state: AnomalyState
  open: boolean
  onToggle: () => void
  className?: string
}) {
  const { t } = useTranslation()
  if (!state.teamId) return null
  const count = state.data?.anomalies.length ?? 0
  const highest = highestSeverity(state.data)
  const label = open ? t('leader.anomalies.hide') : t('leader.anomalies.show')
  return (
    <button
      type="button"
      onClick={onToggle}
      title={count > 0 ? `${label} (${t('leader.anomalies.count', { count })})` : label}
      aria-label={count > 0 ? `${label} (${t('leader.anomalies.count', { count })})` : label}
      aria-pressed={open}
      aria-controls="dashboard-what-changed"
      className={cn(
        'relative flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
        open
          ? cn('border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/40', THEME_ICON_CLASS)
          : 'border-gray-200 bg-white text-gray-500 hover:text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:text-gray-100',
        className,
      )}
    >
      <Radar className="h-4 w-4" />
      {count > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-gray-900',
            highest === 'high' ? 'bg-red-500' : highest === 'medium' ? 'bg-amber-500' : 'bg-gray-400',
          )}
        />
      )}
    </button>
  )
}

// The detectors, in the order the explainer lists them (the ones on first). Each row pairs the
// subject icon used in the callouts themselves with a plain-language "what it
// means" line, so a leader can map a message back to the rule that produced it.
const HELP_CHECKS: Array<{ code: WhatChangedCheck; icon: typeof Building2 }> = [
  { code: 'account_burn_spike', icon: Building2 },
  { code: 'contributor_over_capacity', icon: UserRound },
  { code: 'contributor_logging_stopped', icon: UserRound },
  { code: 'activity_type_shift', icon: Tag },
  { code: 'unlinked_spike', icon: Users },
  { code: 'sync_failures', icon: Users },
  { code: 'deal_gone_quiet', icon: Hourglass },
  { code: 'drafts_piling_up', icon: FilePen },
  { code: 'contributor_under_capacity', icon: UserRound },
  { code: 'demo_trouble', icon: MonitorPlay },
  { code: 'logging_lag', icon: Clock },
  { code: 'skill_slipped', icon: GraduationCap },
]

const FALLBACK_SUMMARY: WhatChangedSummary = {
  baselineWeeks: DEFAULT_WHAT_CHANGED.baselineWeeks,
  minHistoryWeeks: DEFAULT_WHAT_CHANGED.minHistoryWeeks,
  maxFindings: DEFAULT_WHAT_CHANGED.maxFindings,
  checks: DEFAULT_WHAT_CHANGED.checks,
  ignoredTypes: {},
  demosOn: true,
  teamCustom: false,
}

// v1.603.0: the help names the window, cap and checks the scan actually ran
// with (Admin → What Changed), not the built-in defaults.
function AnomalyHelp({ settings }: { settings?: WhatChangedSummary }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const s = settings ?? FALLBACK_SUMMARY
  const offCount = Object.values(s.checks).filter((v) => !v).length

  return (
    <InfoPopover ariaLabel={t('leader.anomalies.help.title')}>
      <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
        <Radar className={cn('h-4 w-4 shrink-0', THEME_ICON_CLASS)} />
        {t('leader.anomalies.help.title')}
      </p>
      <p className="mb-2 text-gray-600 dark:text-gray-400">{t('leader.anomalies.help.intro')}</p>

      <p className="mb-1 font-semibold text-gray-800 dark:text-gray-200">
        {t('leader.anomalies.help.window_heading')}
      </p>
      <p className="mb-3 text-gray-600 dark:text-gray-400">{t('leader.anomalies.help.window_body', { weeks: s.baselineWeeks })}</p>

      <p className="mb-1.5 font-semibold text-gray-800 dark:text-gray-200">
        {t('leader.anomalies.help.checks_heading')}
      </p>
      <ul className="mb-3 flex flex-col gap-2">
        {[...HELP_CHECKS].sort((a, b) => Number(s.checks[b.code] === true) - Number(s.checks[a.code] === true)).map(({ code, icon: Icon }) => {
          const off = s.checks[code] === false
          const ignored = s.ignoredTypes?.[code] ?? []
          return (
          <li key={code} className={cn('flex items-start gap-2', off && 'opacity-60')}>
            <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5 font-medium text-gray-800 dark:text-gray-200">
                {t(`leader.anomalies.help.checks.${code}.name`, { context: crmCtx })}
                {off && (
                  <span className="inline-flex items-center gap-0.5 rounded-full border border-gray-300 px-1.5 text-[10px] font-normal text-gray-600 dark:border-gray-600 dark:text-gray-300">
                    <PowerOff className="h-2.5 w-2.5" />{t('leader.anomalies.help.check_off')}
                  </span>
                )}
              </span>
              <span className="block text-gray-600 dark:text-gray-400">
                {t(`leader.anomalies.help.checks.${code}.body`, { context: crmCtx, weeks: s.baselineWeeks })}
              </span>
              {!off && code === 'demo_trouble' && s.demosOn === false && (
                <span className="block text-[11px] text-gray-500 dark:text-gray-400">{t('leader.anomalies.help.demos_off')}</span>
              )}
              {!off && ignored.length > 0 && (
                <span className="block text-[11px] text-gray-500 dark:text-gray-400">{t('leader.anomalies.help.ignores', { types: ignored.join(', ') })}</span>
              )}
            </span>
          </li>
          )
        })}
      </ul>

      <p className="mb-1 font-semibold text-gray-800 dark:text-gray-200">
        {t('leader.anomalies.help.severity_heading')}
      </p>
      <ul className="mb-3 flex flex-col gap-1">
        <li className="flex items-start gap-1.5 text-red-700 dark:text-red-400">
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('leader.anomalies.help.severity_high')}</span>
        </li>
        <li className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('leader.anomalies.help.severity_medium')}</span>
        </li>
        <li className="flex items-start gap-1.5 text-gray-600 dark:text-gray-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('leader.anomalies.help.severity_low')}</span>
        </li>
      </ul>

      <p className="mb-1 font-semibold text-gray-800 dark:text-gray-200">
        {t('leader.anomalies.help.quiet_heading')}
      </p>
      <p className="mb-3 text-gray-600 dark:text-gray-400">
        {t('leader.anomalies.help.quiet_body', { max: s.maxFindings, minWeeks: s.minHistoryWeeks })}
      </p>

      <p className="flex items-start gap-1.5 border-t border-gray-200 pt-2 text-gray-600 dark:border-gray-700 dark:text-gray-400">
        <SlidersHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          {s.teamCustom ? t('leader.anomalies.help.settings_team') : t('leader.anomalies.help.settings_app')}
          {offCount > 0 && ` ${t('leader.anomalies.help.checks_off', { count: offCount })}`}
        </span>
      </p>
    </InfoPopover>
  )
}

function AnomalyRow({ a, n, pointed }: { a: Anomaly; n: number | null; pointed: boolean }) {
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => { if (pointed) row.current?.scrollIntoView({ block: 'nearest' }) }, [pointed])
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const { user } = useCurrentUser()
  const Icon = SUBJECT_ICON[a.subjectType] ?? Info
  const tone = a.severity === 'high'
    ? 'text-red-700 dark:text-red-400'
    : a.severity === 'medium'
    ? 'text-amber-700 dark:text-amber-400'
    : 'text-gray-600 dark:text-gray-400'
  const Sev = a.severity === 'high' ? XCircle : a.severity === 'medium' ? AlertTriangle : Info
  return (
    <li ref={row} className={cn('flex items-start gap-1.5 rounded px-1 text-xs', tone, pointed && 'bg-blue-100 dark:bg-blue-950/60')}>
      {n !== null && <span className="w-4 shrink-0 text-right tabular-nums text-gray-500 dark:text-gray-400">{n}</span>}
      <Sev className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
      <span className="min-w-0 flex-1">
        {t(`leader.anomalies.codes.${a.code}`, { ...a.params, context: crmCtx })}
        {a.subjectType === 'skill' && hasPermission(user, 'dashboard.aiAssessments') && (
          <Link to="/dashboard?tab=aiAssessments" className="ml-1.5 inline-flex items-center gap-0.5 font-medium text-blue-600 hover:underline dark:text-blue-400">
            {t('leader.anomalies.open_scores')}<ArrowUpRight className="h-3 w-3 shrink-0" />
          </Link>
        )}
      </span>
    </li>
  )
}
