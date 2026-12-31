// Importing CriteriaIQ's solutions as ImpactIQ products (Admin → Products →
// Import from CriteriaIQ), so both apps list the same ones.
//
// A CriteriaIQ solution with components becomes one product per component:
// the solution's name is the product family and the component's name is the
// component ("Acme Vault" with "Cloud" and "On-premises"). A solution without
// components becomes one product.
//
// Each imported product remembers where it came from (products.criteriaiq_ref),
// so importing again updates that product instead of adding another.

import { isUuid } from './uuid.js'

export type CriteriaIqImportKind = 'solution' | 'component'

export interface CriteriaIqImportSolution {
  id: string
  name: string
  description: string | null
  iconName: string | null
  components: ReadonlyArray<{ id: string; name: string; description: string | null }>
}

export interface CriteriaIqImportItem {
  /** "solution:<id>" or "component:<solution id>:<component id>". */
  ref: string
  kind: CriteriaIqImportKind
  /** The product family: the CriteriaIQ solution's name. */
  family: string
  /** The component, or null for a solution without components. */
  moduleLabel: string | null
  description: string | null
  /** The solution's lucide icon name; components carry their solution's. */
  iconName: string | null
}

export interface CriteriaIqImportExisting {
  id: string
  name: string
  family: string | null
  moduleLabel: string | null
  criteriaiqRef: string | null
}

/** Most items one import request may name. */
export const CRITERIAIQ_IMPORT_MAX_ITEMS = 500

/** Whether a ref names CriteriaIQ records by their UUIDs, in the two forms above. */
export function isCriteriaIqImportRef(ref: string): boolean {
  const [kind, ...ids] = ref.split(':')
  return ids.length === (kind === 'solution' ? 1 : kind === 'component' ? 2 : -1) && ids.every(isUuid)
}

function norm(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Everything CriteriaIQ has that can be imported, in CriteriaIQ's order. */
export function criteriaIqImportItems(solutions: readonly CriteriaIqImportSolution[]): CriteriaIqImportItem[] {
  const items: CriteriaIqImportItem[] = []
  for (const s of solutions) {
    const family = s.name.trim()
    if (!family) continue
    if (s.components.length === 0) {
      items.push({ ref: `solution:${s.id}`, kind: 'solution', family, moduleLabel: null, description: s.description, iconName: s.iconName })
      continue
    }
    for (const c of s.components) {
      const moduleLabel = c.name.trim()
      if (!moduleLabel) continue
      items.push({ ref: `component:${s.id}:${c.id}`, kind: 'component', family, moduleLabel, description: c.description, iconName: s.iconName })
    }
  }
  return items
}

/** The name ImpactIQ gives a newly imported product. */
export function criteriaIqImportName(item: Pick<CriteriaIqImportItem, 'family' | 'moduleLabel'>): string {
  return item.moduleLabel ? `${item.family} - ${item.moduleLabel}` : item.family
}

export type CriteriaIqImportMatch =
  | { state: 'linked'; productId: string }
  | { state: 'match'; productId: string }
  | { state: 'new' }

/**
 * The product an item already is: the one linked to it, else the single
 * unlinked product with the same name (or, for a component, the same family
 * and component). Two or more candidates is no match, so nothing is guessed.
 */
export function matchCriteriaIqImportItem(item: CriteriaIqImportItem, products: readonly CriteriaIqImportExisting[]): CriteriaIqImportMatch {
  const linked = products.find((p) => p.criteriaiqRef === item.ref)
  if (linked) return { state: 'linked', productId: linked.id }
  const free = products.filter((p) => !p.criteriaiqRef)
  const name = norm(criteriaIqImportName(item))
  const family = norm(item.family)
  const hits = free.filter((p) => {
    if (norm(p.name) === name) return true
    if (item.kind === 'component') return norm(p.family) === family && norm(p.moduleLabel) === norm(item.moduleLabel)
    return !p.moduleLabel && norm(p.family) === family
  })
  return hits.length === 1 ? { state: 'match', productId: hits[0]!.id } : { state: 'new' }
}
