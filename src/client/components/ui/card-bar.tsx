import { type HTMLAttributes } from 'react'
import { cn } from '../../lib/utils.js'
import { useCardBarLook } from '../../store/branding.js'
import { CARD_BAR_LOOKS, type CardBarLook } from '../../../shared/cardBar.js'

// The title bar across the top of a card. Every card with a title inside it
// uses this. How it looks is the active theme's choice (Admin → Appearance →
// Theming); the looks are listed in shared/cardBar.ts.

/** The card's own padding, which the bar reaches across to touch the card's edges. */
export type CardBarPad = 'none' | 'sm' | 'md' | 'lg'

const PAD: Record<CardBarPad, string> = {
  none: 'px-4',
  sm: '-mx-3 -mt-3 mb-3 px-3',
  md: '-mx-4 -mt-4 mb-3 px-4',
  lg: '-mx-5 -mt-5 mb-4 px-5',
}

export function cardBarClass(look: CardBarLook): string {
  // `dark` turns on the dark: variants of everything inside the bar (index.css, @custom-variant dark).
  return cn('card-bar', `card-bar-${look}`, CARD_BAR_LOOKS[look].dark && 'dark')
}

export interface CardBarProps extends HTMLAttributes<HTMLDivElement> {
  pad?: CardBarPad
  /** False keeps the card's plain title, e.g. while the card is folded or for a day that isn't today. */
  active?: boolean
}

export function CardBar({ pad = 'md', active = true, className, ...props }: CardBarProps) {
  const look = useCardBarLook()
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-t-[7px] py-2.5',
        PAD[pad],
        active && cardBarClass(look),
        className,
      )}
      {...props}
    />
  )
}
