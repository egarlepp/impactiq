import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BadgeCheck, Building2, Contact, Handshake, IdCard, Presentation, User, Users, type LucideIcon } from 'lucide-react'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { demoCustomerSide, demoInternalPeople, type DemoInternalPerson } from '../../../shared/demoPeople.js'
import type { DemoSummary } from '../../../shared/demoRecord.js'
import { CARD, INFO_PILL, MUTED_PILL } from './demoUi.js'
import { cn } from '../../lib/utils.js'

// Who is on the call, on a demo's Overview (src/shared/demoPeople.ts). Two
// sides drawn the same way, one person per row with a role pill: Internal (the
// presenter, the Rep from the CRM, anyone added on the form) and Customer side
// (the demo's roles, with the names typed for them). One icon button in the
// card's title row switches both sides between titles only and titles with
// names; the choice is a per-reader convenience kept in the browser.

const SHOW_KEY = 'impactiq-demo-people-show'
type Show = 'titles' | 'names'

function readShow(): Show {
  try { return localStorage.getItem(SHOW_KEY) === 'titles' ? 'titles' : 'names' } catch { return 'names' }
}

const SIDE_TITLE = 'mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const MUTED = 'text-sm text-gray-500 dark:text-gray-400'
const SWITCH = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-600 transition-colors hover:bg-gray-50 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 print:hidden dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-indigo-300'

/** The role shown beside one of our people: worded here for the presenter and the Rep, as typed for the rest. */
export function useInternalRoleLabel(): (p: DemoInternalPerson) => string {
  const { t } = useTranslation()
  return (p) => (p.kind === 'presenter' ? t('demos.people.presenter') : p.kind === 'rep' ? t('demos.people.rep') : p.role)
}

interface Row {
  key: string
  icon: LucideIcon
  name: string
  role: string
  pill: string
  hint?: string
}

/** One side of the call. With titles only, a row is its role pill; a person with no role keeps their name. */
function Side({ icon: Icon, title, rows, show, empty }: { icon: LucideIcon; title: string; rows: Row[]; show: Show; empty: string }) {
  return (
    <div>
      <p className={SIDE_TITLE}><Icon className="h-3.5 w-3.5" />{title}</p>
      {rows.length === 0 ? <p className={MUTED}>{empty}</p> : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
              <r.icon className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
              {r.name && (show === 'names' || !r.role) && <span className="break-words font-medium">{r.name}</span>}
              {r.role && <span className={r.pill} title={r.hint}><IdCard className="h-3 w-3" />{r.role}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function DemoPeopleCard({ demo }: { demo: DemoSummary }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const roleLabel = useInternalRoleLabel()
  const [show, setShowState] = useState<Show>(readShow)
  const toggle = () => {
    const next: Show = show === 'names' ? 'titles' : 'names'
    setShowState(next)
    try { localStorage.setItem(SHOW_KEY, next) } catch { /* the choice just isn't remembered */ }
  }

  const internal: Row[] = demoInternalPeople(demo).map((p) => ({
    key: `${p.kind}-${p.name}`,
    icon: p.kind === 'presenter' ? Presentation : p.kind === 'rep' ? Handshake : User,
    name: p.name,
    role: roleLabel(p),
    pill: p.kind === 'added' ? MUTED_PILL : INFO_PILL,
    ...(p.kind === 'rep' ? { hint: t('demos.people.rep_hint', { record: t('sf.opportunity', { context: crmCtx }) }) } : {}),
  }))
  // With titles only a role is listed once, however many names it has.
  const customer: Row[] = demoCustomerSide(demo.roles, demo.customerPeople).flatMap(({ role, names }) => (show === 'titles' || names.length === 0
    ? [{ key: role, icon: User, name: '', role, pill: MUTED_PILL }]
    : names.map((name) => ({ key: `${role}-${name}`, icon: User, name, role, pill: MUTED_PILL }))))

  // v1.534.0: partners on the call, named with their typed role.
  const partners: Row[] = demo.partnerPeople.map((p) => ({ key: `partner-${p.name}`, icon: Handshake, name: p.name, role: p.role, pill: MUTED_PILL }))

  const hint = t(show === 'names' ? 'demos.people.switch_to_titles' : 'demos.people.switch_to_names')
  const SwitchIcon = show === 'names' ? IdCard : Contact

  return (
    <section className={CARD}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.form.field_roles')}
        </h3>
        <button type="button" onClick={toggle} className={SWITCH} title={hint} aria-label={hint} aria-pressed={show === 'names'}>
          <SwitchIcon className="h-4 w-4" />
        </button>
      </div>
      <div className={cn('grid grid-cols-1 gap-4', partners.length > 0 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
        <Side icon={BadgeCheck} title={t('demos.people.internal')} rows={internal} show={show} empty={t('demos.overview.no_roles')} />
        <Side icon={Building2} title={t('demos.people.customer')} rows={customer} show={show} empty={t('demos.overview.no_roles')} />
        {partners.length > 0 && <Side icon={Handshake} title={t('demos.plan_page.people_partners')} rows={partners} show="names" empty={t('demos.overview.no_roles')} />}
      </div>
    </section>
  )
}
