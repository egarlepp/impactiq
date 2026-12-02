// The Demo Library (docs/demos.md, phase 3): everything a team's published
// products have for a demo, to read and search before one is planned. Pure
// types and helpers, shared by the route and the page.
import type { DemoCompetitorCard, DemoDiscoveryQuestion, DemoObjection, DemoRescueAnswer } from './demoContent.js'
import type { DemoProductRef } from './demoRecord.js'
import type { DemoStep } from './demoSteps.js'

export type DemoLibraryRescue = Pick<DemoRescueAnswer, 'id' | 'question' | 'answer' | 'keywords'>

/** One published product with all of its demo content. */
export interface DemoLibraryProduct extends DemoProductRef {
  tagline: string
  family: string | null
  moduleLabel: string | null
  closingQuestion: string
  steps: DemoStep[]
  discovery: DemoDiscoveryQuestion[]
  objections: DemoObjection[]
  competitors: DemoCompetitorCard[]
  /** Rescue Me answers for every product, or linked to this one. */
  rescue: DemoLibraryRescue[]
  /** Copied documentation covers this product (v1.512.0), so the library's search can be carried into it. */
  docs: boolean
}

export const DEMO_LIBRARY_QUERY_MAX = 200
/** The most documentation passages the library shows for one search. */
export const DEMO_LIBRARY_DOC_HITS = 6

/** The words of a search, lower case. */
export function libraryWords(query: string): string[] {
  return query.slice(0, DEMO_LIBRARY_QUERY_MAX).toLowerCase().split(/\s+/).filter((w) => w !== '')
}

function matches(words: readonly string[], parts: readonly (string | null | undefined)[]): boolean {
  const text = parts.filter((p): p is string => typeof p === 'string').join('\n').toLowerCase()
  return words.every((w) => text.includes(w))
}

const stepText = (s: DemoStep): string[] => [
  s.title, s.why, s.checkIn, ...s.talkTrack, ...s.keyPoints, ...s.doSteps.flatMap((d) => [d.action, d.nav, d.tip]),
]

/** How many pieces of content a product has (each step, question, objection, card and answer counts once). */
export function libraryItemCount(p: DemoLibraryProduct): number {
  return p.steps.length + p.discovery.length + p.objections.length + p.competitors.length + p.rescue.length + (p.closingQuestion.trim() ? 1 : 0)
}

/**
 * The product with only the content a search finds: every word of the search
 * must be in the same step, question, objection, card or answer. A search that
 * matches the product itself (name, tagline, type, component) keeps all of it.
 * An empty search changes nothing.
 */
export function filterLibraryProduct(p: DemoLibraryProduct, query: string): DemoLibraryProduct {
  const words = libraryWords(query)
  if (words.length === 0) return p
  if (matches(words, [p.name, p.tagline, p.family, p.moduleLabel])) return p
  return {
    ...p,
    closingQuestion: matches(words, [p.closingQuestion]) ? p.closingQuestion : '',
    steps: p.steps.filter((s) => matches(words, stepText(s))),
    discovery: p.discovery.filter((q) => matches(words, [q.question, q.hint, ...q.options.flatMap((o) => [o.label, o.impactText])])),
    objections: p.objections.filter((o) => matches(words, [o.question, o.answer])),
    competitors: p.competitors.filter((c) => matches(words, [c.competitor, ...c.points.flatMap((x) => [x.headline, x.detail])])),
    rescue: p.rescue.filter((r) => matches(words, [r.question, r.answer, ...r.keywords])),
  }
}

/** Minutes of every step of a product. */
export function libraryMinutes(p: Pick<DemoLibraryProduct, 'steps'>): number {
  return p.steps.reduce((sum, s) => sum + s.durationMinutes, 0)
}

export interface DemoLibraryGroup {
  /** The product type; null for products with none. */
  family: string | null
  products: DemoLibraryProduct[]
}

/** Products under their type, types by name, products with no type last. */
export function groupLibraryProducts(products: readonly DemoLibraryProduct[]): DemoLibraryGroup[] {
  const groups = new Map<string, DemoLibraryProduct[]>()
  for (const p of products) {
    const key = p.family?.trim() ?? ''
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([family, list]) => ({ family: family === '' ? null : family, products: [...list].sort((a, b) => a.name.localeCompare(b.name)) }))
}
