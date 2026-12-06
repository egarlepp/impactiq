import { useTranslation } from 'react-i18next'
import { Compass, Frown, Target, UserRound } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { DEMO_PERSONA_FIELDS, type DemoPersonaField, type DemoRole } from '../../../shared/demoContent.js'

// The profile of each Demo Persona on a call (v1.540.0): goals, context and
// frustrations, as written under Playbooks → Demo Personas. Used by Plan a Demo
// and the run sheet. Fields left blank are not shown.

const FIELD_ICON: Record<DemoPersonaField, typeof Target> = { goals: Target, context: Compass, frustrations: Frown }
const FIELD_TONE: Record<DemoPersonaField, string> = {
  goals: 'text-emerald-600 dark:text-emerald-400',
  context: 'text-sky-600 dark:text-sky-400',
  frustrations: 'text-amber-600 dark:text-amber-400',
}

/** `showLabel` false leaves the name out, where the row above already shows it. */
export function PersonaProfiles({ personas, className, showLabel = true }: { personas: Pick<DemoRole, 'id' | 'label' | DemoPersonaField>[]; className?: string; showLabel?: boolean }) {
  const { t } = useTranslation()
  if (personas.length === 0) return null
  return (
    <ul className={cn('grid grid-cols-1 gap-2 lg:grid-cols-2', className)}>
      {personas.map((p) => (
        <li key={p.id} className="break-inside-avoid rounded-md border border-gray-200 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-900">
          {showLabel && (
            <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
              <UserRound className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="break-words">{p.label}</span>
            </p>
          )}
          <dl className="flex flex-col gap-1.5">
            {DEMO_PERSONA_FIELDS.filter((f) => p[f].trim() !== '').map((f) => {
              const Icon = FIELD_ICON[f]
              return (
                <div key={f} className="flex items-start gap-1.5">
                  <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', FIELD_TONE[f])} />
                  <div className="min-w-0">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{t(`admin.demo_roles.field_${f}`)}</dt>
                    <dd className="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-300">{p[f]}</dd>
                  </div>
                </div>
              )
            })}
          </dl>
        </li>
      ))}
    </ul>
  )
}
