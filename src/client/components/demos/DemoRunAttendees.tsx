import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Handshake, UserRound, UserX, Users } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { DEMO_PERSONA_FIELDS } from '../../../shared/demoContent.js'
import { demoInternalPeople } from '../../../shared/demoPeople.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import { demoPersonKey } from '../../../shared/demoRun.js'
import { CARD } from './demoUi.js'
import { THEME_TEXT } from './plan/planUi.js'

// Who is on the call, in the presenter view (v1.569.0): everyone the demo lists
// on the customer side and the partners, each ticked. Unticking someone marks
// them as not on the call (kept on the run). Opened from the header's button (v1.636.0). Folded the card shows the names;
// open it shows each person's persona profile: goals, context and frustrations.

interface Attendee {
  key: string
  name: string
  /** The persona or role, when the name is a person's. */
  role: string
  partner: boolean
}

/** The people a run can tick off: named customers, a persona listed with no name, and the partners. */
export function attendeesOf(demo: Pick<DemoDetail, 'roles' | 'customerPeople' | 'partnerPeople'>): Attendee[] {
  const out: Attendee[] = []
  for (const role of demo.roles) {
    const named = demo.customerPeople.filter((p) => p.role.toLowerCase() === role.toLowerCase())
    if (named.length === 0) out.push({ key: demoPersonKey('role', role), name: role, role: '', partner: false })
    for (const p of named) out.push({ key: demoPersonKey('customer', p.name), name: p.name, role, partner: false })
  }
  for (const p of demo.partnerPeople) out.push({ key: demoPersonKey('partner', p.name), name: p.name, role: p.role, partner: true })
  return out
}

export function DemoRunAttendees({ demo, absent, onToggle }: { demo: DemoDetail; absent: readonly string[]; onToggle: (key: string) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  const people = useMemo(() => attendeesOf(demo), [demo])
  const persona = (a: Attendee) => demo.personas.find((p) => p.label.trim().toLowerCase() === (a.role || a.name).trim().toLowerCase()) ?? null
  const here = people.filter((p) => !absent.includes(p.key)).length
  const ours = demoInternalPeople(demo).map((p) => (
    p.kind === 'presenter' ? t('demos.run.attendees_you') : `${p.name} (${p.kind === 'rep' ? t('demos.people.rep') : p.role || t('demos.people.internal')})`
  ))
  return (
    <section aria-label={t('demos.run.attendees_title')} className={cn(CARD, 'px-4 py-2.5')}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={t('demos.run.attendees_hint')} className="flex items-center gap-2 text-left text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Users className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />{t('demos.run.attendees_title')}
          {people.length > 0 && <span className="font-normal text-gray-500 dark:text-gray-400">{t('demos.run.attendees_count', { on: here, total: people.length })}</span>}
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-gray-500 transition-transform dark:text-gray-400', open && 'rotate-180')} />
        </button>
        {people.length === 0
          ? <p className="flex-1 text-sm text-gray-500 dark:text-gray-400">{t('demos.run.attendees_empty')}</p>
          : (
            <ul className="flex flex-1 flex-wrap gap-1.5">
              {people.map((p) => {
                const on = !absent.includes(p.key)
                return (
                  <li key={p.key}>
                    <label className={cn('inline-flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1 text-sm', on ? 'border-gray-200 dark:border-gray-700' : 'border-dashed border-gray-300 opacity-70 dark:border-gray-600')}>
                      <input type="checkbox" checked={on} onChange={() => onToggle(p.key)} className="h-4 w-4 accent-[var(--color-primary-light,#2563eb)] dark:accent-[var(--color-primary-dark,#3b82f6)]" />
                      <span className={cn('font-medium', on ? 'text-gray-900 dark:text-gray-100' : 'text-gray-500 line-through dark:text-gray-400')}>{p.name}</span>
                      {p.partner && <span className="inline-flex items-center gap-1 rounded bg-violet-100 px-1.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300"><Handshake className="h-3 w-3" />{t('demos.run.attendees_partner')}</span>}
                      {!on && <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 text-[11px] font-semibold text-gray-600 dark:bg-gray-700 dark:text-gray-300"><UserX className="h-3 w-3" />{t('demos.run.attendees_absent')}</span>}
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        <span className="text-xs text-gray-500 dark:text-gray-400">{t('demos.run.attendees_our_side', { people: ours.join(' · ') })}</span>
      </div>
      {open && people.length > 0 && (
        <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {people.map((p) => {
            const profile = persona(p)
            return (
              <li key={p.key} className={cn('rounded-md border border-gray-200 p-2.5 text-xs dark:border-gray-700', absent.includes(p.key) && 'opacity-60')}>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100"><UserRound className={cn('h-3.5 w-3.5 shrink-0', THEME_TEXT)} /><span className="min-w-0 break-words">{p.name}</span></p>
                {p.role && <p className={cn('mb-1 break-words font-medium', THEME_TEXT)}>{p.role}</p>}
                {profile
                  ? DEMO_PERSONA_FIELDS.filter((f) => profile[f].trim() !== '').map((f) => (
                    <p key={f} className="whitespace-pre-wrap break-words text-gray-700 dark:text-gray-300"><span className="font-semibold">{t(`admin.demo_roles.field_${f}`)}</span> · {profile[f]}</p>
                  ))
                  : <p className="text-gray-500 dark:text-gray-400">{t('demos.run.attendees_no_profile')}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
