import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/utils.js'
import { SKILL_LOW_LEVEL } from '../../../shared/skillGaps.js'

/** A criterion's levels one after another, oldest first (v1.621.0). Leaders only: a presenter is never sent levels. */
export function SkillLevelBoxes({ levels }: { levels: (number | null)[] }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap gap-1">
      {levels.map((level, i) => (
        <span
          key={i}
          title={level === null ? t('demos.coaching.not_observed') : t('demos.coaching.level', { level })}
          className={cn(
            'inline-flex h-6 w-6 items-center justify-center rounded border text-xs font-semibold tabular-nums',
            level === null || level <= SKILL_LOW_LEVEL
              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300',
          )}
        >
          {level ?? '–'}
        </span>
      ))}
    </div>
  )
}
