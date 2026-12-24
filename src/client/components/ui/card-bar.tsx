import { type HTMLAttributes } from 'react'
import { cn } from '../../lib/utils.js'

// The title bar across the top of a card. Every card with a title inside it
// uses this, so the look is set in one place.
//
// To change the look of every card in the app, change CARD_BAR_LOOK to another
// key of CARD_BAR_LOOKS. To add a look, add a key here and its `.card-bar-<key>`
// rule in index.css ("Card title bars"). No card needs an edit for either.

/** `dark`: the bar is dark in both modes, so what sits on it takes its dark mode colors. */
export const CARD_BAR_LOOKS = {
  /** Dark theme color, with a faint grid that fades in toward the right. */
  'fading-grid': { dark: true },
  /** Dark theme color alone. */
  solid: { dark: true },
  /** A light theme tint that fades into the card. */
  'soft-fade': { dark: false },
  /** No bar: the title sits on the card. */
  plain: { dark: false },
} as const satisfies Record<string, { dark: boolean }>

export type CardBarLook = keyof typeof CARD_BAR_LOOKS

export const CARD_BAR_LOOK: CardBarLook = 'fading-grid'

/** The card's own padding, which the bar reaches across to touch the card's edges. */
export type CardBarPad = 'none' | 'sm' | 'md' | 'lg'

const PAD: Record<CardBarPad, string> = {
  none: 'px-4',
  sm: '-mx-3 -mt-3 mb-3 px-3',
  md: '-mx-4 -mt-4 mb-3 px-4',
  lg: '-mx-5 -mt-5 mb-4 px-5',
}

export function cardBarClass(look: CardBarLook = CARD_BAR_LOOK): string {
  // `dark` turns on the dark: variants of everything inside the bar (index.css, @custom-variant dark).
  return cn('card-bar', `card-bar-${look}`, CARD_BAR_LOOKS[look].dark && 'dark')
}

export interface CardBarProps extends HTMLAttributes<HTMLDivElement> {
  pad?: CardBarPad
  /** False keeps the card's plain title, e.g. while the card is folded or for a day that isn't today. */
  active?: boolean
}

export function CardBar({ pad = 'md', active = true, className, ...props }: CardBarProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-t-[7px] py-2.5',
        PAD[pad],
        active && cardBarClass(),
        className,
      )}
      {...props}
    />
  )
}
