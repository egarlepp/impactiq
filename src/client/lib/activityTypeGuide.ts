import type { ActivityType } from '../store/team.js'

// The Guide's activity type cards, shared with the header's global search so
// both show the same types and link to the same cards.

// Meeting is left out by design: it's the highest-volume, most generic type
// and doesn't need a "when to use this" card.
export function guideCardTypes(types: ActivityType[]): ActivityType[] {
  return types
    .filter((at) => at.isActive && at.name !== 'Meeting')
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

export const GUIDE_TYPE_HASH = '#guide-type-'

/** The card's element id, and the hash that opens the Guide at it. */
export function guideTypeAnchor(typeId: string): string {
  return `${GUIDE_TYPE_HASH.slice(1)}${typeId}`
}

export function guideTypeHref(typeId: string): string {
  return `/guide#${guideTypeAnchor(typeId)}`
}
