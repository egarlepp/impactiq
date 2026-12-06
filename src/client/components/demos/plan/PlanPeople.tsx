import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BadgeCheck, Building2, ChevronRight, Handshake, Info, Plus, Trash2, UserPlus, UsersRound, X } from 'lucide-react'
import { DEMO_CUSTOMER_PEOPLE_MAX, DEMO_INTERNAL_PEOPLE_MAX, DEMO_PARTNER_PEOPLE_MAX, DEMO_PERSON_EMAIL_MAX, DEMO_PERSON_NAME_MAX, DEMO_PERSON_ROLE_MAX } from '../../../../shared/demoPeople.js'
import { movePlanPersonRow, newPlanPersonRow, PLAN_PERSON_SIDES, type PlanPersonRow, type PlanPersonSide } from '../../../../shared/demoPlanPage.js'
import { personasForLabels, type DemoRole } from '../../../../shared/demoContent.js'
import { cn } from '../../../lib/utils.js'
import { PersonaProfiles } from '../PersonaProfiles.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { MUTED_PILL, INFO_PILL } from '../demoUi.js'
import { HINT } from './planUi.js'

// Who is on the call: everyone on the activity's meeting invite, split by
// email domain into the customer side, partners (v1.534.0: any other outside
// company) and ours. Each customer gets one of the Demo Personas or a role
// typed under Other (v1.540.0: the picked personas' profiles show underneath); partners and ours get a free-text role. People added here
// go on the activity only: never on the Outlook meeting, and nobody gets an email.

const OTHER = '__other'
const SIDE_HEAD = 'mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300'

export function PlanPeople({ rows, onChange, roleGroups, personas, keptRoles, onDropKeptRole, fromActivity }: {
  rows: PlanPersonRow[]
  onChange: (rows: PlanPersonRow[]) => void
  roleGroups: { group: string; labels: string[] }[]
  /** The Demo Personas with their profiles, to show the ones picked. */
  personas: DemoRole[]
  /** Roles from earlier with nobody in them, kept until removed. */
  keptRoles: string[]
  onDropKeptRole: (role: string) => void
  fromActivity: boolean
}) {
  const { t } = useTranslation()
  const known = new Set(roleGroups.flatMap((g) => g.labels.map((l) => l.toLowerCase())))
  // Rows whose role is typed (Other), by key: a typed role not in the team's list opens this way too.
  const [typed, setTyped] = useState<Set<string>>(() => new Set(rows.filter((r) => r.side === 'customer' && r.role && !known.has(r.role.toLowerCase())).map((r) => r.key)))
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [side, setSide] = useState<PlanPersonRow['side']>('customer')

  const customers = rows.filter((r) => r.side === 'customer')
  const partners = rows.filter((r) => r.side === 'partner')
  const ours = rows.filter((r) => r.side === 'internal')
  const picked = personasForLabels(personas, [...customers.map((r) => r.role), ...keptRoles])
  const update = (key: string, patch: Partial<PlanPersonRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const remove = (key: string) => onChange(rows.filter((r) => r.key !== key))
  const full = (s: PlanPersonSide) => (s === 'customer' ? customers.length >= DEMO_CUSTOMER_PEOPLE_MAX : s === 'partner' ? partners.length >= DEMO_PARTNER_PEOPLE_MAX : ours.length >= DEMO_INTERNAL_PEOPLE_MAX)
  const sideLabel = (s: PlanPersonSide) => t(s === 'customer' ? 'demos.people.customer' : s === 'partner' ? 'demos.plan_page.people_partners' : 'demos.plan_page.people_internal')
  const move = (r: PlanPersonRow, next: PlanPersonSide) => {
    if (next === r.side || full(next)) return
    onChange(rows.map((x) => (x.key === r.key ? movePlanPersonRow(x, next) : x)))
  }
  const trimmedEmail = email.trim()
  const emailOk = !trimmedEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
  const candidate = name.trim() ? newPlanPersonRow(side, name, trimmedEmail || null) : null
  const duplicate = !!candidate && rows.some((r) => r.key === candidate.key || r.name.toLowerCase() === candidate.name.toLowerCase())
  function add() {
    if (!candidate || duplicate || !emailOk || full(side)) return
    onChange([...rows, candidate])
    setName('')
    setEmail('')
  }

  const personLabel = (r: PlanPersonRow) => (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">
        <span className="break-words">{r.name}</span>
        {!r.fromInvite && <span className={INFO_PILL}><UserPlus className="h-3 w-3" />{t('demos.plan_page.people_added_badge')}</span>}
      </span>
      {r.email && <span className="block truncate text-[11px] text-gray-500 dark:text-gray-400">{r.email}</span>}
    </span>
  )
  const rowActions = (r: PlanPersonRow) => (
    <span className="flex shrink-0 items-center gap-1">
      <Select className="h-8 w-32 text-xs" value="" aria-label={t('demos.plan_page.people_move_to_for', { name: r.name })} title={t('demos.plan_page.people_move_to')}
        onChange={(e) => { const v = e.target.value; if (v === 'customer' || v === 'partner' || v === 'internal') move(r, v) }}>
        <option value="">{t('demos.plan_page.people_move_to')}</option>
        {PLAN_PERSON_SIDES.filter((s) => s !== r.side).map((s) => <option key={s} value={s} disabled={full(s)}>{sideLabel(s)}</option>)}
      </Select>
      <Button type="button" size="sm" variant="ghost" onClick={() => remove(r.key)}
        title={t(r.fromInvite ? 'demos.plan_page.people_remove_invited' : 'common.remove')} aria-label={t('common.remove')}>
        <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
      </Button>
    </span>
  )

  const freeTextList = (list: PlanPersonRow[], placeholderKey: string) => (
    <ul className="flex flex-col gap-1.5">
      {list.map((r) => (
        <li key={r.key} className="flex flex-wrap items-center gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
          {personLabel(r)}
          <Input className="h-8 w-48 text-xs" value={r.role} maxLength={DEMO_PERSON_ROLE_MAX} placeholder={t(placeholderKey)}
            aria-label={t('demos.plan_page.people_role_for', { name: r.name })} onChange={(e) => update(r.key, { role: e.target.value })} />
          {rowActions(r)}
        </li>
      ))}
    </ul>
  )

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className={SIDE_HEAD}><Building2 className="h-3.5 w-3.5" />{t('demos.people.customer')}</p>
        <p className={cn(HINT, 'mb-2')}>{t('demos.plan_page.people_customer_hint')}</p>
        {customers.length === 0 && <p className={HINT}>{t(fromActivity ? 'demos.plan_page.people_none_invited' : 'demos.plan_page.people_none')}</p>}
        <ul className="flex flex-col gap-1.5">
          {customers.map((r) => {
            const isTyped = typed.has(r.key)
            const value = isTyped ? OTHER : known.has(r.role.toLowerCase()) ? roleGroups.flatMap((g) => g.labels).find((l) => l.toLowerCase() === r.role.toLowerCase()) ?? '' : ''
            return (
              <li key={r.key} className={cn('flex flex-wrap items-center gap-2 rounded-md border p-2', r.role.trim() ? 'border-gray-200 dark:border-gray-700' : 'border-red-200 bg-red-50/40 dark:border-red-900 dark:bg-red-950/20')}>
                {personLabel(r)}
                <span className="flex min-w-[12rem] flex-1 flex-wrap items-center gap-1.5 sm:flex-none">
                  <Select
                    className="h-8 w-48 text-xs"
                    aria-label={t('demos.plan_page.people_role_for', { name: r.name })}
                    value={value}
                    onChange={(e) => {
                      const v = e.target.value
                      if (v === OTHER) { setTyped((s) => new Set(s).add(r.key)); update(r.key, { role: '' }); return }
                      setTyped((s) => { const n = new Set(s); n.delete(r.key); return n })
                      update(r.key, { role: v })
                    }}
                  >
                    <option value="">{t('demos.plan_page.people_pick_role')}</option>
                    {roleGroups.map((g) => (
                      <optgroup key={g.group || '-'} label={g.group || t('demos.form.roles_other')}>
                        {g.labels.map((l) => <option key={l} value={l}>{l}</option>)}
                      </optgroup>
                    ))}
                    <option value={OTHER}>{t('demos.plan_page.people_role_other')}</option>
                  </Select>
                  {isTyped && (
                    <Input className="h-8 w-40 text-xs" value={r.role} maxLength={DEMO_PERSON_ROLE_MAX} autoFocus={!r.role}
                      placeholder={t('demos.plan_page.people_role_other_placeholder')} aria-label={t('demos.plan_page.people_role_for', { name: r.name })}
                      onChange={(e) => update(r.key, { role: e.target.value })} />
                  )}
                </span>
                {rowActions(r)}
              </li>
            )
          })}
        </ul>
        {keptRoles.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <span className={HINT}>{t('demos.plan_page.people_kept_roles')}</span>
            {keptRoles.map((role) => (
              <span key={role} className={MUTED_PILL}>
                {role}
                <button type="button" onClick={() => onDropKeptRole(role)} title={t('common.remove')} aria-label={t('common.remove')}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        {picked.length > 0 && (
          <details open className="group mt-3 rounded-md border border-gray-200 bg-gray-50/60 p-2 dark:border-gray-700 dark:bg-gray-800/40">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
              <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
              <UsersRound className="h-3.5 w-3.5" />{t('demos.plan_page.people_personas', { count: picked.length })}
            </summary>
            <PersonaProfiles personas={picked} collapsible className="mt-2" />
          </details>
        )}
      </div>

      <div>
        <p className={SIDE_HEAD}><Handshake className="h-3.5 w-3.5" />{t('demos.plan_page.people_partners')}</p>
        <p className={cn(HINT, 'mb-2')}>{t('demos.plan_page.people_partners_hint')}</p>
        {partners.length === 0 && <p className={HINT}>{t('demos.plan_page.people_partners_none')}</p>}
        {freeTextList(partners, 'demos.plan_page.people_partner_role')}
      </div>

      <div>
        <p className={SIDE_HEAD}><BadgeCheck className="h-3.5 w-3.5" />{t('demos.plan_page.people_internal')}</p>
        <p className={cn(HINT, 'mb-2')}>{t('demos.plan_page.people_internal_hint')}</p>
        {ours.length === 0 && <p className={HINT}>{t('demos.plan_page.people_none')}</p>}
        {freeTextList(ours, 'demos.plan_page.people_internal_role')}
      </div>

      <div className="rounded-md border border-dashed border-gray-300 p-2 dark:border-gray-600">
        <p className={SIDE_HEAD}><UserPlus className="h-3.5 w-3.5" />{t('demos.people.add_person')}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Input className="h-8 min-w-0 flex-1 text-sm" value={name} maxLength={DEMO_PERSON_NAME_MAX} placeholder={t('demos.people.person_name')} aria-label={t('demos.people.person_name')}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
          <Input className={cn('h-8 min-w-0 flex-1 text-sm', !emailOk && 'border-red-400 dark:border-red-500')} type="email" value={email} maxLength={DEMO_PERSON_EMAIL_MAX}
            placeholder={t('demos.plan_page.people_email')} aria-label={t('demos.plan_page.people_email')} aria-invalid={!emailOk}
            onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
          <Select className="h-8 w-36 text-xs" value={side} aria-label={t('demos.plan_page.people_side')}
            onChange={(e) => { const v = e.target.value; setSide(v === 'internal' || v === 'partner' ? v : 'customer') }}>
            {PLAN_PERSON_SIDES.map((s) => <option key={s} value={s}>{sideLabel(s)}</option>)}
          </Select>
          <Button type="button" size="sm" variant="outline" onClick={add} disabled={!candidate || duplicate || !emailOk || full(side)}>
            <Plus className="h-3.5 w-3.5" />{t('demos.plan_page.people_add')}
          </Button>
        </div>
        {duplicate && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{t('demos.plan_page.people_duplicate')}</p>}
        <p className={cn(HINT, 'mt-1.5 flex items-start gap-1')}>
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          {t(fromActivity ? 'demos.plan_page.people_add_note' : 'demos.plan_page.people_add_note_no_activity')}
        </p>
      </div>
    </div>
  )
}
