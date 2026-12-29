import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, Clock, Handshake, Target, Users } from 'lucide-react'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { demoCustomerSide } from '../../../shared/demoPeople.js'
import { typedDemoDeal, type DemoSummary } from '../../../shared/demoRecord.js'

// The line over the demo's name in the Green room: the Opportunity (or Deal)
// and Account it is for, how long the meeting is, the Rep and who is coming.
// The record names and the Rep come from the linked activity, as the CRM last
// gave them; a demo with no linked activity shows the meeting length only.

export function DemoStartFacts({ demo }: { demo: DemoSummary }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const crm = demo.crm
  const typed = typedDemoDeal(demo)
  const account = crm ? crm.accountName ?? (crm.whatType === 'Account' ? crm.whatName : null) : null
  const guests = demoCustomerSide(demo.roles, demo.customerPeople).flatMap((r) => (r.names.length > 0 ? r.names : [r.role]))
  const rows: { key: string; icon: ComponentType<{ className?: string }>; label: string; value: string }[] = [
    ...(crm?.whatName && crm.whatType !== 'Account' ? [{ key: 'what', icon: Target, label: t('sf.opportunity', { context: crmCtx }), value: crm.whatName }] : []),
    ...(account ? [{ key: 'account', icon: Building2, label: t('sf.account', { context: crmCtx }), value: account }] : []),
    ...(typed?.company ? [{ key: 'company', icon: Building2, label: t('demos.plan_page.deal_company_label'), value: typed.company }] : []),
    ...(typed ? [{ key: 'deal', icon: Target, label: t('demos.plan_page.deal_deal_label'), value: typed.noDeal ? t('demos.plan_page.deal_none') : typed.deal ?? '' }] : []),
    ...(demo.meetingMinutes === null ? [] : [{ key: 'length', icon: Clock, label: t('demos.sheet.length'), value: t('demos.minutes', { count: demo.meetingMinutes }) }]),
    ...(crm?.repName ? [{ key: 'rep', icon: Handshake, label: t('demos.people.rep'), value: crm.repName }] : []),
    ...(guests.length > 0 ? [{ key: 'guests', icon: Users, label: t('demos.run.attendees_title'), value: guests.join(', ') }] : []),
  ]
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-[15px] text-[#c5d1ee]">
      {rows.map((r) => (
        <div key={r.key} title={r.label} className="flex min-w-0 items-center gap-2">
          <dt className="sr-only">{r.label}</dt>
          <r.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-[#9db8ff]" />
          <dd className="min-w-0 break-words">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}
