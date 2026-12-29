import { useState, type ComponentType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, ExternalLink, Eye, EyeOff, Handshake, Presentation, Shapes, Target, Users } from 'lucide-react'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { useCrmRecordHref } from '../../hooks/useCrmRecordHref.js'
import { demoCustomerSide, presenterRows } from '../../../shared/demoPeople.js'
import { typedDemoDeal, type DemoSummary } from '../../../shared/demoRecord.js'
import type { DemoRunView } from '../../../shared/demoRun.js'
import { formatDemoAcv } from './demoUi.js'

// The deal in the Green room (v1.638.0). Over the demo's name: the Account, the
// Opportunity (or Deal) and who is coming; the record the demo is for opens in
// the CRM. Under it, a box with the Rep, the type of demo, the ACV and who
// presents. The record names and the Rep come from the linked activity, as the
// CRM last gave them. The ACV is hidden until asked for, every time: the
// screen may already be shared.

const ICON = 'h-4 w-4 shrink-0 text-[#9db8ff]'

export function DemoStartFacts({ demo, record }: { demo: DemoSummary; record: DemoRunView['record'] }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const href = useCrmRecordHref(record)
  const crm = demo.crm
  const typed = typedDemoDeal(demo)
  const account = crm ? crm.accountName ?? (crm.whatType === 'Account' ? crm.whatName : null) : null
  const guests = demoCustomerSide(demo.roles, demo.customerPeople).flatMap((r) => (r.names.length > 0 ? r.names : [r.role]))
  const rows: { key: string; icon: ComponentType<{ className?: string }>; label: string; value: string; link?: boolean }[] = [
    ...(account ? [{ key: 'account', icon: Building2, label: t('sf.account', { context: crmCtx }), value: account, link: record?.type === 'Account' }] : []),
    ...(typed?.company ? [{ key: 'company', icon: Building2, label: t('demos.plan_page.deal_company_label'), value: typed.company }] : []),
    ...(crm?.whatName && crm.whatType !== 'Account' ? [{ key: 'what', icon: Target, label: t('sf.opportunity', { context: crmCtx }), value: crm.whatName, link: record?.type === 'Opportunity' }] : []),
    ...(typed ? [{ key: 'deal', icon: Target, label: t('demos.plan_page.deal_deal_label'), value: typed.noDeal ? t('demos.plan_page.deal_none') : typed.deal ?? '' }] : []),
    ...(guests.length > 0 ? [{ key: 'guests', icon: Users, label: t('demos.run.attendees_title'), value: guests.join(', ') }] : []),
  ]
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-[15px] text-[#c5d1ee]">
      {rows.map((r) => (
        <div key={r.key} title={r.link && href ? undefined : r.label} className="flex min-w-0 items-center gap-2">
          <dt className="sr-only">{r.label}</dt>
          <r.icon aria-hidden="true" className={ICON} />
          <dd className="min-w-0 break-words">
            {r.link && href
              ? (
                <a href={href} target="_blank" rel="noopener noreferrer" title={t('sf_preview.open_in_sf', { context: crmCtx })} className="inline-flex items-center gap-1.5 text-white underline decoration-[#9db8ff] underline-offset-4 hover:decoration-white">
                  {r.value}<ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#9db8ff]" />
                </a>
              )
              : r.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Fact({ icon: Icon, label, children }: { icon: ComponentType<{ className?: string }>; label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 flex-1 basis-44 border-l border-t border-white/20 px-4 py-2.5">
      <dt className="text-[13px] text-[#9db8ff]">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-2 font-semibold"><Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-[#9db8ff]" />{children}</dd>
    </div>
  )
}

export function DemoDealFacts({ demo }: { demo: DemoSummary }) {
  const { t, i18n } = useTranslation()
  const [shown, setShown] = useState(false)
  const rep = demo.crm?.repName
  // A demo with no activity knows the Opportunity's Amount only, so it says Amount.
  const value = demo.pipeline?.acv ?? demo.crm?.amount ?? null
  const valueLabel = demo.pipeline ? t('demos.green_room.acv') : t('demos.plan_page.deal_amount')
  const presenting = presenterRows(demo)
  if (!rep && !demo.subtypeName && value === null && presenting.length === 0) return null
  const flip = t(shown ? 'demos.green_room.hide_value' : 'demos.green_room.show_value', { value: valueLabel })
  return (
    // The cells carry their own left and top lines; the box hides the outermost ones, however they wrap.
    <div className="mt-4 max-w-[780px] overflow-hidden rounded-xl border border-white/25 bg-white/8">
      <dl className="-ml-px -mt-px flex flex-wrap">
        {rep && <Fact icon={Handshake} label={t('demos.people.rep')}><span className="min-w-0 break-words">{rep}</span></Fact>}
        {demo.subtypeName && <Fact icon={Shapes} label={t('demos.green_room.demo_type')}><span className="min-w-0 break-words">{demo.subtypeName}</span></Fact>}
        {value !== null && (
          <div className="min-w-0 flex-1 basis-44 border-l border-t border-white/20 px-4 py-2.5">
            <dt className="text-[13px] text-[#9db8ff]">{valueLabel}</dt>
            <dd className="mt-0.5 flex items-center gap-2 font-semibold">
              <span className="min-w-0 flex-1 tabular-nums">{shown ? formatDemoAcv(value, i18n.language) : t('demos.green_room.value_hidden')}</span>
              <button type="button" onClick={() => setShown(!shown)} title={flip} aria-label={flip} className="-my-2.5 -mr-2.5 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-[#c5d1ee] hover:bg-white/10 hover:text-white">
                {shown ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
              </button>
            </dd>
          </div>
        )}
        {presenting.length > 0 && (
          <div className="w-full border-l border-t border-white/20 px-4 py-2.5">
            <dt className="text-[13px] text-[#9db8ff]">{t('demos.green_room.presenting')}</dt>
            <dd className="mt-0.5 flex items-start gap-2">
              <Presentation aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#9db8ff]" />
              <ul className="flex min-w-0 flex-wrap gap-x-8 gap-y-2">
                {presenting.map((p) => (
                  <li key={`${p.partner}:${p.name}`} className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-semibold">
                      {p.name}
                      {p.partner && <span className="inline-flex items-center gap-1 rounded-full border border-white/30 px-2 text-xs font-medium"><Handshake aria-hidden="true" className="h-3 w-3" />{t('demos.green_room.partner')}</span>}
                    </span>
                    <span className="block text-[13px] text-[#c5d1ee]">{p.products.join(', ')}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}
