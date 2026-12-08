import { useTranslation } from 'react-i18next'
import { Clock, ListX, MonitorPlay } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import type { CutReason, PlanStepInput } from '../../../shared/demoPlan.js'
import { INFO_PILL, MUTED_PILL } from './demoUi.js'

// What a plan that follows the presenter's script (v1.571.0) says about itself wherever its steps are listed:
// how many use cases the script holds, how far it runs over the meeting, and the main steps it leaves out.
// Nothing is drawn for a plan with no script, so those screens read as they did before.

interface ScriptedPlan {
  scripted: boolean
  steps: readonly PlanStepInput[]
  cut: readonly { step: PlanStepInput; reason: CutReason }[]
  budgetMinutes: number | null
  plannedMinutes: number
}

const OVER_PILL = 'inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'

/** The steps a scripted plan leaves out; none for a plan with no script. */
export function scriptLeftOut<S extends PlanStepInput>(plan: { scripted: boolean; cut: readonly { step: S; reason: CutReason }[] }): S[] {
  return plan.scripted ? plan.cut.filter((c) => c.reason === 'script').map((c) => c.step) : []
}

/** The pills beside a plan's step count. */
export function ScriptPlanPills({ plan }: { plan: ScriptedPlan }) {
  const { t } = useTranslation()
  if (!plan.scripted) return null
  const useCases = new Set(plan.steps.filter((s) => s.role === 'core' && s.useCaseId).map((s) => s.useCaseId)).size
  const over = plan.budgetMinutes === null ? 0 : plan.plannedMinutes - plan.budgetMinutes
  const leftOut = scriptLeftOut(plan).length
  return (
    <>
      <span className={INFO_PILL}><MonitorPlay className="h-3 w-3" />{t('demos.script.followed', { count: useCases })}</span>
      {over > 0 && <span className={OVER_PILL}><Clock className="h-3 w-3" />{t('demos.script.over', { count: over })}</span>}
      {leftOut > 0 && <span className={MUTED_PILL}><ListX className="h-3 w-3" />{t('demos.script.left_out_count', { count: leftOut })}</span>}
    </>
  )
}

/** The steps the script leaves out, under the list of the ones it runs. */
export function ScriptLeftOut({ plan, className }: { plan: ScriptedPlan; className?: string }) {
  const { t } = useTranslation()
  const steps = scriptLeftOut(plan)
  if (steps.length === 0) return null
  return (
    <div className={cn('break-inside-avoid border-t border-gray-200 pt-3 dark:border-gray-700', className)}>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"><ListX className="h-3.5 w-3.5" />{t('demos.script.left_out_title')}</p>
      <p className="mt-1 break-words text-sm text-gray-600 dark:text-gray-300">{steps.map((s) => `${s.title} (${t('demos.minutes', { count: s.durationMinutes })})`).join(' · ')}</p>
    </div>
  )
}
