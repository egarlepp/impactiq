import { DynamicIcon } from '../ui/icon-picker.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import { cn } from '../../lib/utils.js'
import type { DemoReviewChoice } from '../../../shared/demoReviewChoices.js'

// The icon of an After The Demo choice (src/shared/demoReviewChoices.ts) in its own color, or
// the theme color when it has none. A choice with no icon gets a small dot, so rows line up.
export function ReviewChoiceGlyph({ item, className }: { item: Pick<DemoReviewChoice, 'icon' | 'iconColor'>; className?: string }) {
  const size = className ?? 'h-4 w-4'
  if (!item.icon) {
    return (
      <span
        aria-hidden="true"
        className={cn('inline-block shrink-0 rounded-full', size, item.iconColor ? '' : 'bg-[var(--color-primary-light,#4f46e5)] dark:bg-[var(--color-primary-dark,#818cf8)]', 'scale-50')}
        style={item.iconColor ? { backgroundColor: item.iconColor } : undefined}
      />
    )
  }
  return (
    <DynamicIcon
      name={item.icon}
      className={cn(size, 'shrink-0', item.iconColor ? '' : THEME_ICON_CLASS)}
      style={item.iconColor ? { color: item.iconColor } : undefined}
    />
  )
}
