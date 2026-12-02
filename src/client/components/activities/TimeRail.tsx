import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/utils.js'

// v1.489.0: the agenda-style time column on the left of every activity card
// (suggested and approved). Start time large and bold, end time under it, the
// hours as a pill in the activity type's colour at the bottom — so scanning a
// day reads like a calendar instead of hunting for a grey line at the bottom.
//
// v1.491.0: the rail is a full-height column flush to the card's left edge,
// filled with a deeper tint of the type colour (11% light, 18% dark, over the
// card's own lighter tint) instead of a divider line, like a calendar's time
// gutter. It undoes the card's p-3 with negative margins, so it must stay the
// first child of the card's last in-flow row. No type colour (private meeting,
// untyped) gets a neutral grey; the grey Non-Activity card gets a darker well.
//
// v1.507.0: `children` sit under the times, above the hours pill. The demo
// button of a demo-type activity goes there (Plan Demo, Start Demo, or the
// monitor icon once the activity has a demo).
//
// Times arrive already formatted for the user's timezone and locale
// (formatTimeInTZ). A trailing AM/PM marker is split off and drawn small so
// the digits stay large; any other locale shape (24-hour, a leading marker
// as in ja) is shown whole.

const MERIDIEM = /^(.*\d)\s*([AaPp]\.?\s?[Mm]\.?)$/

function splitMeridiem(time: string): { main: string; meridiem: string | null } {
  const m = MERIDIEM.exec(time.trim())
  const main = m?.[1]
  const meridiem = m?.[2]
  return main && meridiem ? { main, meridiem } : { main: time, meridiem: null }
}

export interface TimeRailProps {
  startTime: string
  endTime: string
  /** Hours already formatted to one decimal, e.g. "1.5". */
  hours: string
  /** Activity type colour; falls back to a neutral pill when absent. */
  color?: string | null
  /** Grey Non-Activity card: everything renders in light-on-dark greys. */
  muted?: boolean
  className?: string
  /** Shown under the times (the demo button). */
  children?: ReactNode
}

type RailStyle = CSSProperties & { '--rail-tint'?: string }

export function TimeRail({ startTime, endTime, hours, color, muted, className, children }: TimeRailProps) {
  const { t } = useTranslation()
  const start = splitMeridiem(startTime)
  const label = t('activity.time_rail.aria', { start: startTime, end: endTime, hours })
  const tinted = !muted && !!color
  const railStyle: RailStyle | undefined = tinted ? { '--rail-tint': color } : undefined
  return (
    <div
      className={cn(
        '-my-3 -ml-3 flex w-[92px] shrink-0 flex-col items-start gap-0.5 py-3 pl-3 pr-2 tabular-nums',
        muted
          ? 'bg-black/20'
          : tinted
          ? 'bg-[color-mix(in_srgb,var(--rail-tint)_11%,transparent)] dark:bg-[color-mix(in_srgb,var(--rail-tint)_18%,transparent)]'
          : 'bg-gray-900/5 dark:bg-black/25',
        className,
      )}
      style={railStyle}
      title={label}
      aria-label={label}
    >
      <span
        className={cn(
          'text-base font-bold leading-tight',
          muted ? 'text-gray-50' : 'text-gray-900 dark:text-gray-50',
        )}
      >
        {start.main}
        {start.meridiem && (
          <span className={cn('ml-0.5 text-[10px] font-semibold', muted ? 'text-gray-300' : 'text-gray-500 dark:text-gray-400')}>
            {start.meridiem}
          </span>
        )}
      </span>
      <span className={cn('whitespace-nowrap text-[11px] leading-tight', muted ? 'text-gray-300' : 'text-gray-500 dark:text-gray-400')}>
        {t('activity.time_rail.until', { time: endTime })}
      </span>
      {children}
      <span
        className={cn(
          'mt-auto rounded px-1.5 py-0.5 text-xs font-bold',
          muted || !color ? 'bg-gray-700 text-gray-50 dark:bg-gray-200 dark:text-gray-900' : 'text-white',
        )}
        style={!muted && color ? { backgroundColor: color } : undefined}
      >
        {t('activity.time_rail.hours', { hours })}
      </span>
    </div>
  )
}
