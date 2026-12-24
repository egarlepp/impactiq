import { useTranslation } from 'react-i18next'
import { MonitorPlay, Shapes, UsersRound, Wrench, type LucideIcon } from 'lucide-react'
import type { DemoPlanSectionKey } from '../../../../shared/demoPlanPage.js'
import { cn } from '../../../lib/utils.js'
import { PHASE_ICON_COLOR, StepDot, phaseCardClass, phaseTone, type PlanStepState } from './planUi.js'

// The numbered steps across the top of Plan a Demo, grouped in the four
// phases, each in its own color. A step's number turns into a tick once its required fields are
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

export function PlanStepper({ states, focus, current, onPick }: {
  states: Record<DemoPlanSectionKey, PlanStepState>
  /** The card open last. */
  focus: DemoPlanSectionKey | null
  /** The phase being worked on, in full color. */
  current: PlanPhaseKey | null
  onPick: (step: DemoPlanSectionKey) => void
}) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('demos.plan_page.steps_title')} className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
      {PLAN_PHASES.map((phase, p) => {
        const PhaseIcon = PHASE_ICON[phase.key]
        const tone = phaseTone(phase.steps.map((s) => states[s]), phase.key === current)
        const done = phase.steps.filter((s) => states[s] === 'done').length
        return (
          <div key={phase.key} className={cn('rounded-lg bg-[var(--phase-bg)] px-3 py-2', phaseCardClass(p + 1, tone))}>
            <div className={cn('mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wide', tone === 'done' ? 'text-gray-500 dark:text-gray-400' : 'text-gray-600 dark:text-gray-300')}>
              <span className="flex items-center gap-1.5"><PhaseIcon className={cn('h-3.5 w-3.5 shrink-0', PHASE_ICON_COLOR)} />{p + 1} · {t(`demos.plan_page.phase_${phase.key}`)}</span>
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
                      className="flex w-full flex-col gap-1 rounded-md p-1 text-left hover:bg-black/[0.03] dark:hover:bg-white/5"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <StepDot n={n} state={state} size="sm" />
                        <span className={cn('truncate text-xs font-medium', tone === 'done' ? 'text-gray-500 dark:text-gray-400' : 'text-gray-800 dark:text-gray-200')}>{t(`demos.plan_page.step_${step}`)}</span>
                      </span>
                      <span className="block h-1 overflow-hidden rounded-full bg-[var(--phase-track)]">
                        <span className={cn('block h-full bg-[var(--phase-bar)]', state === 'done' ? 'w-full' : state === 'partial' ? 'w-2/3' : 'w-0')} />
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
