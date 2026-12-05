import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, CalendarClock, CircleDollarSign, Gauge, RefreshCw, TrendingUp, Target } from 'lucide-react'
import { useCrmLabelContext } from '../../../store/crmProvider.js'
import { PILL, formatDemoAcv } from '../demoUi.js'
import { THEME_TEXT } from './planUi.js'

// Plan a Demo's deal bar (option D2): the company, and when the demo is for an
// Opportunity (or Deal) its Sales Stage and Forecast Category as the active
// CRM last gave them. From the linked activity these are the nightly refresh;
// from a record picked on the form, what the search returned at the time.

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

// `leading` (the page's Back link) sits first, before the company, so the page
// spends no row of its own on it.
export function PlanDealBar({ deal, leading, emptyText }: {
  deal: PlanDealInfo | null
  leading?: ReactNode
  /** v1.532.1: the bar is always shown; with no record this says why it is empty. */
  emptyText?: string
}) {
  const { t, i18n } = useTranslation()
  const crmCtx = useCrmLabelContext()
  if (!deal) {
    return (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-dashed border-gray-300 bg-white px-4 py-2.5 shadow-sm dark:border-gray-600 dark:bg-gray-800">
        {leading}
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
          <Building2 className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
          <span>{emptyText}</span>
        </span>
      </div>
    )
  }
  const isOpp = deal.recordType === 'Opportunity'
  const sourceText = t(deal.source === 'activity' ? 'demos.plan_page.deal_source_activity' : 'demos.plan_page.deal_source_demo')
  const close = deal.closeDate ? new Date(`${deal.closeDate}T12:00:00`) : null
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      {leading && (
        <span className="-ml-2 flex items-center border-r border-gray-200 pr-3 dark:border-gray-700">{leading}</span>
      )}
      {deal.companyName && (
        <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Building2 className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
          <span className="truncate">{deal.companyName}</span>
        </span>
      )}
      {deal.recordName && (isOpp || deal.recordName !== deal.companyName) && (
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
          <TrendingUp className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
          <span className={LABEL}>{isOpp ? t('sf.opportunity', { context: crmCtx }) : deal.recordType === 'Account' ? t('sf.account', { context: crmCtx }) : deal.recordType}</span>
          <span className="truncate font-medium">{deal.recordName}</span>
        </span>
      )}
      {isOpp && (
        <>
          <span className={STAGE_PILL}><Target className="h-3 w-3" />{t('demos.plan_page.deal_stage', { value: deal.salesStage ?? t('demos.plan_page.deal_unknown') })}</span>
          <span className={FORECAST_PILL}><Gauge className="h-3 w-3" />{t('demos.plan_page.deal_forecast', { value: deal.forecastCategory ?? t('demos.plan_page.deal_unknown') })}</span>
          {deal.amount !== null && (
            <span className="flex items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
              <CircleDollarSign className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
              <span className={LABEL}>{t('demos.plan_page.deal_amount')}</span>
              <span className="font-medium">{formatDemoAcv(deal.amount, i18n.language)}</span>
            </span>
          )}
          {close && !Number.isNaN(close.getTime()) && (
            <span className="flex items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
              <CalendarClock className={`h-4 w-4 shrink-0 ${THEME_TEXT}`} />
              <span className={LABEL}>{t('demos.plan_page.deal_close')}</span>
              <span className="font-medium">{close.toLocaleDateString(i18n.language, { dateStyle: 'medium' })}</span>
            </span>
          )}
        </>
      )}
      {/* Icon only, so the bar stays one row; the source line is the tooltip. */}
      <span
        className="ml-auto flex items-center text-gray-400 dark:text-gray-500"
        title={sourceText}
        aria-label={sourceText}
        role="img"
      >
        <RefreshCw className="h-3.5 w-3.5" />
      </span>
    </div>
  )
}
