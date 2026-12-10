import { createContext, useContext } from 'react'
import type { IntegrationGroupKind } from './IntegrationGroup.js'

// The thick left edge that marks which Admin → Integrations group a card sits
// in: green for Active, gray for Not active. IntegrationGroup provides the kind
// to its direct cards; a card resets it to null for anything nested inside its
// body, so a card within a card (Call Transcripts' provider cards) has no edge.
export const GROUP_EDGE: Record<IntegrationGroupKind, string> = {
  active: 'border-l-4 border-l-green-500 dark:border-l-green-400',
  inactive: 'border-l-4 border-l-gray-400 dark:border-l-gray-400',
}

export const IntegrationGroupContext = createContext<IntegrationGroupKind | null>(null)

export function useIntegrationGroupEdge(): string {
  const kind = useContext(IntegrationGroupContext)
  return kind ? GROUP_EDGE[kind] : ''
}
