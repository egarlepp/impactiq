import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, CalendarClock, ChevronDown, CircleDollarSign, CircleSlash, Gauge, Keyboard, Link2, Pencil, RefreshCw, TrendingUp, Target, X } from 'lucide-react'
import { useCrmLabelContext } from '../../../store/crmProvider.js'
import { SfSearch, type SearchTab, type SfSelection } from '../../salesforce/SfSearch.js'
import { cn } from '../../../lib/utils.js'
import { Input } from '../../ui/input.js'
import { PILL, formatDemoAcv } from '../demoUi.js'
import { THEME_EDGE_TOP, THEME_TEXT, THEME_TINT } from './planUi.js'
import { DEMO_TITLE_MAX } from '../../../../shared/demoRecord.js'

// Plan a Demo's deal bar (option D2): the company, and when the demo is for an
// Opportunity (or Deal) its Sales Stage and Forecast Category as the active
// CRM last gave them. From the linked activity these are the nightly refresh;
// from a record picked on the form, what the search returned at the time.
// v1.576.0: the company and the deal are required. An icon toggle switches
// between picking them from the CRM and typing their names; a typed deal can
// also be "No deal yet". Typed names show no Stage, Forecast, Amount or Close.

export interface PlanDealInfo {
  companyName: string | null
  recordType: string | null
  recordName: string | null
  salesStage: string | null
  forecastCategory: string | null
  amount: number | null
  closeDate: string | null
  source: 'activity' | 'demo'
}

const STAGE_PILL = `${PILL} border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300`
const FORECAST_PILL = `${PILL} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
const LABEL = 'text-[11px] font-medium text-gray-500 dark:text-gray-400'

const EMPTY = '—'
const NAME_MAX = 255
const REQUIRED_MARK = <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>
const PICK_BUTTON = 'inline-flex items-center gap-1.5 rounded-md border border-dashed border-gray-300 px-2 py-1 text-sm font-medium text-gray-700 hover:border-gray-400 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700/50'

/** v1.532.1: picking the company or deal from the bar itself, when the demo has no activity record. */
export interface PlanDealPicker {
  teamId: string
  onPick: (s: SfSelection | null) => void
}

// A pick button and its search popover (the same search as Log Activity), opened on one tab.
function PickSlot({ label, icon, tab, picker, children, required, missing }: {
  label: string
  icon: ReactNode
  tab: SearchTab
  picker: PlanDealPicker
  /** v1.576.0: the slot must be filled; outlined in red while `missing`. */
  required?: boolean
  missing?: boolean
  /** What the slot shows once something is picked; the button becomes a small change icon beside it. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const changeLabel = t('demos.plan_page.deal_change')
  return (
    <span ref={ref} className="relative flex min-w-0 items-center gap-1.5">
      {children
        ? (
          <>
            {children}
            <button type="button" onClick={() => setOpen((o) => !o)} title={changeLabel} aria-label={changeLabel} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200">
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </>
        )
        : (
          <button type="button" onClick={() => setOpen((o) => !o)} className={cn(PICK_BUTTON, missing && 'border-red-400 dark:border-red-500')} aria-expanded={open} aria-required={required || undefined}>
            {icon}{label}{required && REQUIRED_MARK}<ChevronDown className="h-3.5 w-3.5 text-gray-400" />
          </button>
        )}
      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 w-[26rem] max-w-[90vw] rounded-lg border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-900">
          <SfSearch value={null} onChange={(v) => { picker.onPick(v); setOpen(false) }} teamId={picker.teamId} initialTab={tab} autoFocus />
        </div>
      )}
    </span>
  )
}

/** v1.576.0: the names typed in the bar when they are not picked from the CRM, and "No deal yet". */
export interface PlanDealTyped {
  company: string
  deal: string
  noDeal: boolean
  onCompany: (v: string) => void
  onDeal: (v: string) => void
  onNoDeal: (v: boolean) => void
}

/** How the company and deal are given: picked from the CRM, or typed. */
export type PlanDealMode = 'crm' | 'typed'


function NoDealButton({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button" aria-pressed={on} onClick={() => onChange(!on)} title={t('demos.plan_page.deal_none_hint')}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        on
          ? 'border-gray-500 bg-gray-600 text-white dark:border-gray-400 dark:bg-gray-300 dark:text-gray-900'
          : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700',
      )}
    >
      <CircleSlash className="h-3 w-3" />{t('demos.plan_page.deal_none')}
    </button>
  )
}

// `leading` (the page's Back link) sits first, before the company, so the page
// spends no row of its own on it. v1.532.1: the bar is always the same shape.
// With nothing linked the company and deal are pick buttons (when `picker` is
// given) and Stage, Forecast, Amount and Close read "—" until one is chosen.
export function PlanDealBar({ deal, leading, picker, emptyText, typed, mode = 'crm', onMode, missing }: {
  deal: PlanDealInfo | null
  leading?: ReactNode
  picker?: PlanDealPicker | null
  /** Why nothing can be picked here (an activity with no record): the tooltip on the empty slots. */
  emptyText?: string
  /** v1.576.0: typing the names. Without it the bar only shows what the CRM gave. */
  typed?: PlanDealTyped
  /** With a picker: whether the names are picked from the CRM or typed. */
  mode?: PlanDealMode
  /** Flips the mode; leave out to hide the toggle (no CRM, or the record comes from an activity). */
  onMode?: (mode: PlanDealMode) => void
  /** Which of the two required names are still missing, outlined in red. */
  missing?: { company: boolean; deal: boolean }
}) {
  const { t, i18n } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const isOpp = deal?.recordType === 'Opportunity'
  const sourceText = deal ? t(deal.source === 'activity' ? 'demos.plan_page.deal_source_activity' : 'demos.plan_page.deal_source_demo') : null
  const close = isOpp && deal?.closeDate ? new Date(`${deal.closeDate}T12:00:00`) : null
  const closeText = close && !Number.isNaN(close.getTime()) ? close.toLocaleDateString(i18n.language, { dateStyle: 'medium' }) : EMPTY
  const amountText = isOpp && deal?.amount !== null && deal?.amount !== undefined ? formatDemoAcv(deal.amount, i18n.language) : EMPTY
  const recordLabel = !deal || isOpp ? t('sf.opportunity', { context: crmCtx }) : deal.recordType === 'Account' ? t('sf.account', { context: crmCtx }) : deal.recordType ?? ''
  const companyIcon = <Building2 className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
  const dealIcon = <TrendingUp className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
  const companyText = deal?.companyName
    ? <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">{companyIcon}<span className="truncate">{deal.companyName}</span></span>
    : null
  const showRecord = !!deal?.recordName && (isOpp || deal.recordName !== deal.companyName)
  const recordText = showRecord
    ? (
      <span className="flex min-w-0 items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
        {dealIcon}
        <span className={LABEL}>{recordLabel}</span>
        <span className="truncate font-medium">{deal!.recordName}</span>
      </span>
    )
    : null
  const emptySlot = (icon: ReactNode, label: string) => (
    <span className="flex items-center gap-1.5 text-sm text-gray-400 dark:text-gray-500" title={emptyText}>
      {icon}<span className={LABEL}>{label}</span><span>{EMPTY}</span>
    </span>
  )
  const clearLabel = t('demos.plan_page.deal_clear')
  const modeLabel = t(mode === 'crm' ? 'demos.plan_page.deal_mode_typed' : 'demos.plan_page.deal_mode_crm')

  return (
    <div className={cn('flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg px-4 py-2.5 shadow-sm', THEME_TINT, THEME_EDGE_TOP)}>
      {leading && (
        <span className="-ml-2 flex items-center border-r border-gray-200 pr-3 dark:border-gray-700">{leading}</span>
      )}
      {picker && mode === 'crm'
        ? (
          <>
            <PickSlot label={t('demos.plan_page.deal_pick_company')} icon={companyIcon} tab="accounts" picker={picker} required missing={!!missing?.company}>{companyText}</PickSlot>
            {/* An Account pick fills the company only; the deal slot still offers a pick, or "No deal yet". */}
            <PickSlot label={t('demos.plan_page.deal_pick_deal')} icon={dealIcon} tab="opportunities" picker={picker} required missing={!!missing?.deal && !typed?.noDeal}>{isOpp ? recordText : null}</PickSlot>
            {!isOpp && typed && <NoDealButton on={typed.noDeal} onChange={typed.onNoDeal} />}
          </>
        )
        : typed
          ? (
            <>
              {companyText ?? (
                <label className="flex items-center gap-1.5">
                  {companyIcon}{REQUIRED_MARK}
                  <Input
                    className={cn('h-8 w-48 text-sm', missing?.company && 'border-red-400 dark:border-red-500')}
                    value={typed.company} maxLength={DEMO_TITLE_MAX} placeholder={t('demos.plan_page.deal_company_placeholder')}
                    aria-label={t('demos.plan_page.deal_company_label')} aria-required="true" aria-invalid={!!missing?.company}
                    onChange={(e) => typed.onCompany(e.target.value)}
                  />
                </label>
              )}
              {isOpp
                ? recordText
                : (
                  <span className="flex items-center gap-1.5">
                    {typed.noDeal ? null : (
                      <label className="flex items-center gap-1.5">
                        {dealIcon}{REQUIRED_MARK}
                        <Input
                          className={cn('h-8 w-48 text-sm', missing?.deal && 'border-red-400 dark:border-red-500')}
                          value={typed.deal} maxLength={NAME_MAX} placeholder={t('demos.plan_page.deal_deal_placeholder')}
                          aria-label={t('demos.plan_page.deal_deal_label')} aria-required="true" aria-invalid={!!missing?.deal}
                          onChange={(e) => typed.onDeal(e.target.value)}
                        />
                      </label>
                    )}
                    <NoDealButton on={typed.noDeal} onChange={typed.onNoDeal} />
                  </span>
                )}
            </>
          )
          : (
            <>
              {companyText ?? emptySlot(companyIcon, t('sf.account', { context: crmCtx }))}
              {recordText ?? (isOpp || !deal ? emptySlot(dealIcon, recordLabel) : null)}
            </>
          )}
      <span className={cn(STAGE_PILL, !isOpp && 'opacity-60')}><Target className="h-3 w-3" />{t('demos.plan_page.deal_stage', { value: isOpp ? deal?.salesStage ?? t('demos.plan_page.deal_unknown') : EMPTY })}</span>
      <span className={cn(FORECAST_PILL, !isOpp && 'opacity-60')}><Gauge className="h-3 w-3" />{t('demos.plan_page.deal_forecast', { value: isOpp ? deal?.forecastCategory ?? t('demos.plan_page.deal_unknown') : EMPTY })}</span>
      <span className="flex items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
        <CircleDollarSign className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
        <span className={LABEL}>{t('demos.plan_page.deal_amount')}</span>
        <span className="font-medium">{amountText}</span>
      </span>
      <span className="flex items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
        <CalendarClock className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
        <span className={LABEL}>{t('demos.plan_page.deal_close')}</span>
        <span className="font-medium">{closeText}</span>
      </span>
      <span className="ml-auto flex items-center gap-1">
        {onMode && (
          <button
            type="button" onClick={() => onMode(mode === 'crm' ? 'typed' : 'crm')}
            title={modeLabel} aria-label={modeLabel}
            className={cn('rounded-md border border-gray-300 bg-white p-1.5 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700', THEME_TEXT)}
          >
            {mode === 'crm' ? <Keyboard className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
          </button>
        )}
        {picker && mode === 'crm' && deal && (
          <button type="button" onClick={() => picker.onPick(null)} title={clearLabel} aria-label={clearLabel} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {/* Icon only, so the bar stays one row; the source line is the tooltip. */}
        {sourceText && (
          <span className="flex items-center text-gray-400 dark:text-gray-500" title={sourceText} aria-label={sourceText} role="img">
            <RefreshCw className="h-3.5 w-3.5" />
          </span>
        )}
      </span>
    </div>
  )
}
