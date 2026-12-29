import { useTranslation } from 'react-i18next'
import { Goal, ListChecks } from 'lucide-react'
import type { DemoPlanUseCase } from '../../../shared/demoUseCases.js'
import { cn } from '../../lib/utils.js'

// The line above a run of steps that show one use case (v1.567.0): its name and
// the goal the buyer wants to reach. Steps in no use case get "Other steps", so
// a reader can tell where the use case before them ends. Used wherever a demo's
// steps are listed: the Overview plan, the run sheet and the presenter view.

export function UseCaseGroupHead({ useCase, className }: { useCase: Pick<DemoPlanUseCase, 'title' | 'goal'> | null; className?: string }) {
  const { t } = useTranslation()
  const Icon = useCase ? Goal : ListChecks
  return (
    <div className={cn('min-w-0', className)}>
      <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200">
        <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary-light,#2563eb)] dark:text-[var(--color-primary-dark,#3b82f6)]" aria-label={t('demos.use_case.label')} />
        <span className="min-w-0 break-words">{useCase ? useCase.title : t('demos.use_case.other_steps')}</span>
      </p>
      {useCase?.goal.trim() && <p className="mt-0.5 break-words pl-5 text-xs text-gray-500 dark:text-gray-400">{t('demos.use_case.goal_line', { goal: useCase.goal.trim() })}</p>}
    </div>
  )
}
