import { useTranslation } from 'react-i18next'
import { MonitorPlay, Shapes, UsersRound, Wrench, type LucideIcon } from 'lucide-react'
import type { DemoPlanSectionKey } from '../../../../shared/demoPlanPage.js'
import { cn } from '../../../lib/utils.js'
import { StepDot, THEME_BORDER, THEME_FILL, THEME_TEXT, type PlanStepState } from './planUi.js'

// The numbered steps across the top of Plan a Demo, grouped in the three
// phases. A step's number turns into a tick once its required fields are
// filled; clicking it opens its phase and card and scrolls there.

export type PlanPhaseKey = 'setup' | 'audience' | 'shape' | 'deliver'

export const PLAN_PHASES: readonly { key: PlanPhaseKey; steps: readonly DemoPlanSectionKey[] }[] = [
  { key: 'setup', steps: ['meeting', 'products'] },
  { key: 'audience', steps: ['people', 'presenters'] },
  { key: 'shape', steps: ['discovery', 'pain'] },
  // v1.570.0: Deliver The Demo, where the script is built from the products' use cases.
  // v1.573.0: Notes moved here, after the script.
  { key: 'deliver', steps: ['script', 'notes'] },
]

/** Each phase's icon, beside its name in the stepper and on its heading. */
export const PHASE_ICON: Record<PlanPhaseKey, LucideIcon> = { setup: Wrench, audience: UsersRound, shape: Shapes, deliver: MonitorPlay }

export const PLAN_STEP_ORDER: readonly DemoPlanSectionKey[] = PLAN_PHASES.flatMap((p) => p.steps)

export function phaseOf(step: DemoPlanSectionKey): PlanPhaseKey {
  return PLAN_PHASES.find((p) => p.steps.includes(step))?.key ?? 'setup'
}

export function PlanStepper({ states, focus, onPick }: {
  states: Record<DemoPlanSectionKey, PlanStepState>
  /** The card open last, ringed in the stepper. */
  focus: DemoPlanSectionKey | null
  onPick: (step: DemoPlanSectionKey) => void
}) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('demos.plan_page.steps_title')} className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
      {PLAN_PHASES.map((phase, p) => {
        const PhaseIcon = PHASE_ICON[phase.key]
        const done = phase.steps.filter((s) => states[s] === 'done').length
        return (
          <div key={phase.key} className={cn('rounded-lg border bg-white px-3 py-2 dark:bg-gray-800', phase.steps.includes(focus as DemoPlanSectionKey) ? THEME_BORDER : 'border-gray-200 dark:border-gray-700')}>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wide text-gray-500 dark:text-gray-400">
              <span className="flex items-center gap-1.5"><PhaseIcon className={cn('h-3.5 w-3.5 shrink-0', THEME_TEXT)} />{p + 1} · {t(`demos.plan_page.phase_${phase.key}`)}</span>
              <span>{t('demos.plan_page.phase_count', { done, total: phase.steps.length })}</span>
            </div>
            <ol className={cn('grid gap-2', phase.steps.length === 3 ? 'grid-cols-3' : phase.steps.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
              {phase.steps.map((step) => {
                const n = PLAN_STEP_ORDER.indexOf(step) + 1
                const state = states[step]
                return (
                  <li key={step}>
                    <button
                      type="button"
                      onClick={() => onPick(step)}
                      aria-current={focus === step ? 'step' : undefined}
                      className="flex w-full flex-col gap-1 rounded-md p-1 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <StepDot n={n} state={state} size="sm" />
                        <span className="truncate text-xs font-medium text-gray-800 dark:text-gray-200">{t(`demos.plan_page.step_${step}`)}</span>
                      </span>
                      <span className="block h-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                        <span className={cn('block h-full', THEME_FILL, state === 'done' ? 'w-full' : state === 'partial' ? 'w-2/3' : 'w-0')} />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        )
      })}
    </nav>
  )
}
