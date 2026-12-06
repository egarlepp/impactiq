import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, Compass, Frown, Target, UserRound } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { DEMO_PERSONA_FIELDS, type DemoPersonaField, type DemoRole } from '../../../shared/demoContent.js'

// The profile of each Demo Persona on a call (v1.540.0): goals, context and
// frustrations, as written under Playbooks → Demo Personas. Used by Plan a Demo,
// the run sheet and the Playbooks list. Fields left blank are not shown. With
// `collapsible`, each persona starts folded to its name and opens on a click;
// paper always gets the whole profile.

const FIELD_ICON: Record<DemoPersonaField, typeof Target> = { goals: Target, context: Compass, frustrations: Frown }
const FIELD_TONE: Record<DemoPersonaField, string> = {
  goals: 'text-emerald-600 dark:text-emerald-400',
  context: 'text-sky-600 dark:text-sky-400',
  frustrations: 'text-amber-600 dark:text-amber-400',
}

type Persona = Pick<DemoRole, 'id' | 'label' | DemoPersonaField>

function ProfileFields({ persona }: { persona: Persona }) {
  const { t } = useTranslation()
  return (
    <dl className="flex flex-col gap-1.5">
      {DEMO_PERSONA_FIELDS.filter((f) => persona[f].trim() !== '').map((f) => {
        const Icon = FIELD_ICON[f]
        return (
          <div key={f} className="flex items-start gap-1.5">
            <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', FIELD_TONE[f])} />
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{t(`admin.demo_roles.field_${f}`)}</dt>
              <dd className="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-300">{persona[f]}</dd>
            </div>
          </div>
        )
      })}
    </dl>
  )
}

/** `showLabel` false leaves the name out, where the row above already shows it. */
export function PersonaProfiles({ personas, className, showLabel = true, collapsible = false }: {
  personas: Persona[]; className?: string; showLabel?: boolean; collapsible?: boolean
}) {
  const { t } = useTranslation()
  // Personas the reader has opened, by id (collapsible only).
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  if (personas.length === 0) return null
  const toggle = (id: string) => setOpen((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  return (
    <ul className={cn('grid grid-cols-1 items-start gap-2 lg:grid-cols-2', className)}>
      {personas.map((p) => {
        const isOpen = !collapsible || open.has(p.id)
        const name = (
          <>
            <UserRound className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span className="break-words">{p.label}</span>
          </>
        )
        const label = t(isOpen ? 'admin.demo_roles.hide_profile' : 'admin.demo_roles.show_profile', { label: p.label })
        return (
          <li key={p.id} className="break-inside-avoid rounded-md border border-gray-200 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-900">
            {collapsible ? (
              <button type="button" onClick={() => toggle(p.id)} aria-expanded={isOpen} title={label} aria-label={label}
                className="flex w-full items-center gap-1.5 text-left text-sm font-medium text-gray-900 hover:text-indigo-700 dark:text-gray-100 dark:hover:text-indigo-300">
                {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400 print:hidden" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-400 print:hidden" />}
                {name}
              </button>
            ) : showLabel && (
              <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">{name}</p>
            )}
            <div className={cn((collapsible || showLabel) && 'mt-1.5', !isOpen && 'hidden print:block')}>
              <ProfileFields persona={p} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
