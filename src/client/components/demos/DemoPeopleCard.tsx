import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BadgeCheck, Building2, Contact, Handshake, IdCard, Presentation, User, Users } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { demoCustomerSide, demoInternalPeople, type DemoInternalPerson } from '../../../shared/demoPeople.js'
import type { DemoSummary } from '../../../shared/demoRecord.js'
import { CARD, INFO_PILL, MUTED_PILL } from './demoUi.js'

// Who is on the call, on a demo's Overview (src/shared/demoPeople.ts). Two
// sides: Internal lists our people with their roles (the presenter, the Rep
// from the CRM, anyone added on the form); Customer side shows the roles as
// pills, with or without the names typed for them. The Titles / Titles and
// Names choice is a per-reader convenience kept in the browser.

const SHOW_KEY = 'impactiq-demo-people-show'
type Show = 'titles' | 'names'

function readShow(): Show {
  try { return localStorage.getItem(SHOW_KEY) === 'titles' ? 'titles' : 'names' } catch { return 'names' }
}

const SIDE_TITLE = 'mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const MUTED = 'text-sm text-gray-500 dark:text-gray-400'
const TOGGLE = 'inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium transition-colors'
const TOGGLE_ON = 'bg-indigo-600 text-white dark:bg-indigo-500'
const TOGGLE_OFF = 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'

/** The role shown beside one of our people: worded here for the presenter and the Rep, as typed for the rest. */
export function useInternalRoleLabel(): (p: DemoInternalPerson) => string {
  const { t } = useTranslation()
  return (p) => (p.kind === 'presenter' ? t('demos.people.presenter') : p.kind === 'rep' ? t('demos.people.rep') : p.role)
}

export function DemoPeopleCard({ demo }: { demo: DemoSummary }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const roleLabel = useInternalRoleLabel()
  const [show, setShowState] = useState<Show>(readShow)
  const setShow = (next: Show) => {
    setShowState(next)
    try { localStorage.setItem(SHOW_KEY, next) } catch { /* the choice just isn't remembered */ }
  }
  const internal = demoInternalPeople(demo)
  const customer = demoCustomerSide(demo.roles, demo.customerPeople)
  const hasNames = demo.customerPeople.length > 0

  return (
    <section className={CARD}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.form.field_roles')}
      </h3>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <p className={SIDE_TITLE}><BadgeCheck className="h-3.5 w-3.5" />{t('demos.people.internal')}</p>
          <ul className="flex flex-col gap-1.5">
            {internal.map((p) => {
              const Icon = p.kind === 'presenter' ? Presentation : p.kind === 'rep' ? Handshake : User
              const role = roleLabel(p)
              return (
                <li key={`${p.kind}-${p.name}`} className="flex flex-wrap items-center gap-1.5 text-sm text-gray-800 dark:text-gray-200">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
                  <span className="break-words font-medium">{p.name}</span>
                  {role && (
                    <span
                      className={p.kind === 'added' ? MUTED_PILL : INFO_PILL}
                      title={p.kind === 'rep' ? t('demos.people.rep_hint', { record: t('sf.opportunity', { context: crmCtx }) }) : undefined}
                    >
                      <IdCard className="h-3 w-3" />{role}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className={cn(SIDE_TITLE, 'mb-0')}><Building2 className="h-3.5 w-3.5" />{t('demos.people.customer')}</p>
            {hasNames && (
              <div role="group" aria-label={t('demos.people.show_label')} className="inline-flex overflow-hidden rounded-md border border-gray-200 print:hidden dark:border-gray-700">
                <button type="button" aria-pressed={show === 'titles'} onClick={() => setShow('titles')} className={cn(TOGGLE, show === 'titles' ? TOGGLE_ON : TOGGLE_OFF)}>
                  <IdCard className="h-3 w-3" />{t('demos.people.show_titles')}
                </button>
                <button type="button" aria-pressed={show === 'names'} onClick={() => setShow('names')} className={cn(TOGGLE, 'border-l border-gray-200 dark:border-gray-700', show === 'names' ? TOGGLE_ON : TOGGLE_OFF)}>
                  <Contact className="h-3 w-3" />{t('demos.people.show_names')}
                </button>
              </div>
            )}
          </div>
          {customer.length === 0 ? <p className={MUTED}>{t('demos.overview.no_roles')}</p> : (
            <div className="flex flex-wrap gap-1">
              {customer.flatMap(({ role, names }) => (show === 'titles' || names.length === 0
                ? [<span key={role} className={MUTED_PILL}><User className="h-3 w-3" />{role}</span>]
                : names.map((name) => (
                  <span key={`${role}-${name}`} className={cn(MUTED_PILL, 'max-w-full shrink')}>
                    <User className="h-3 w-3 shrink-0" />
                    <span className="break-words">{role}</span>
                    <span className="break-words font-semibold text-gray-900 dark:text-gray-100">{name}</span>
                  </span>
                ))))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
