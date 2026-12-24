// The looks a card's title bar can have (v1.614.0). A theme names one (app_themes.colors.cardBarLook); a theme that
// names none uses the fading grid. The color is never part of the choice: every look is mixed from the theme's primary
// color. To add a look, add a key here, its `.card-bar-<key>` rule in index.css ("Card title bars") and its
// `admin.themes.card_bar_<key>` name and description in every locale. No card needs an edit.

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

export const CARD_BAR_LOOK_KEYS = Object.keys(CARD_BAR_LOOKS) as [CardBarLook, ...CardBarLook[]]

export const DEFAULT_CARD_BAR_LOOK: CardBarLook = 'fading-grid'

export function cardBarLookOf(value: unknown): CardBarLook {
  return CARD_BAR_LOOK_KEYS.includes(value as CardBarLook) ? (value as CardBarLook) : DEFAULT_CARD_BAR_LOOK
}
