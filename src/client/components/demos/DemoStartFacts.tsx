import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, Clock, Handshake, Target } from 'lucide-react'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { typedDemoDeal, type DemoSummary } from '../../../shared/demoRecord.js'

// What the presenter sees before starting the demo's clock: how long the
// meeting is, the Opportunity (or Deal) and Account it is for, and the Rep.
// The record names and the Rep come from the linked activity, as the CRM last
// gave them; a demo with no linked activity shows the meeting length only.

export function DemoStartFacts({ demo }: { demo: DemoSummary }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const crm = demo.crm
  const typed = typedDemoDeal(demo)
  const account = crm ? crm.accountName ?? (crm.whatType === 'Account' ? crm.whatName : null) : null
  const rows: { key: string; icon: ComponentType<{ className?: string }>; label: string; value: string }[] = [
    { key: 'length', icon: Clock, label: t('demos.sheet.length'), value: demo.meetingMinutes === null ? t('demos.no_length') : t('demos.minutes', { count: demo.meetingMinutes }) },
    ...(crm?.whatName && crm.whatType !== 'Account' ? [{ key: 'what', icon: Target, label: t('sf.opportunity', { context: crmCtx }), value: crm.whatName }] : []),
    ...(account ? [{ key: 'account', icon: Building2, label: t('sf.account', { context: crmCtx }), value: account }] : []),
    ...(typed?.company ? [{ key: 'company', icon: Building2, label: t('demos.plan_page.deal_company_label'), value: typed.company }] : []),
    ...(typed ? [{ key: 'deal', icon: Target, label: t('demos.plan_page.deal_deal_label'), value: typed.noDeal ? t('demos.plan_page.deal_none') : typed.deal ?? '' }] : []),
    ...(crm?.repName ? [{ key: 'rep', icon: Handshake, label: t('demos.people.rep'), value: crm.repName }] : []),
  ]
  return (
    <dl className="grid w-full grid-cols-1 gap-2 rounded-md border border-gray-200 bg-gray-50 p-3 text-left sm:grid-cols-2 dark:border-gray-700 dark:bg-gray-900">
      {rows.map((r) => (
        <div key={r.key} className="flex min-w-0 items-start gap-2">
          <r.icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
          <div className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{r.label}</dt>
            <dd className="break-words text-sm font-medium text-gray-900 dark:text-gray-100">{r.value}</dd>
          </div>
        </div>
      ))}
    </dl>
  )
}
