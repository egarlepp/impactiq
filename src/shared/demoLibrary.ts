// The Demo Library (docs/demos.md, phase 3): everything a team's published
// products have for a demo, to read and search before one is planned. Pure
// types and helpers, shared by the route and the page.
import { buildDemoPlan } from './demoPlan.js'
import type { DemoScriptItem } from './demoScript.js'
import type { DemoCompetitorCard, DemoDiscoveryQuestion, DemoObjection, DemoRescueAnswer } from './demoContent.js'
import type { DemoProductRef } from './demoRecord.js'
import type { DemoOpenQuestion, DemoStory, DemoValueStatement } from './demoScriptLibrary.js'
import type { DemoStep } from './demoSteps.js'
import type { DemoUseCase } from './demoUseCases.js'

export type DemoLibraryRescue = Pick<DemoRescueAnswer, 'id' | 'question' | 'answer' | 'keywords'>

/** A value statement as the library reads it: with the wording of the pains and added outcomes it is tied to. */
export type DemoLibraryValueStatement = Pick<DemoValueStatement, 'id' | 'statement' | 'kind' | 'outcomeKeys'> & { painLabels: string[]; outcomeLabels: string[] }
export type DemoLibraryStory = Pick<DemoStory, 'id' | 'title' | 'customerProfile' | 'situation' | 'approach' | 'result'>
export type DemoLibraryOpenQuestion = Pick<DemoOpenQuestion, 'id' | 'question' | 'groupLabel'>

/**
 * A use case as the library reads it (v1.547.0): approved, with the wording of the added outcomes
 * it serves. Its value statements, stories and questions are ids into the product's own lists, and
 * its steps are the product's steps that point at it.
 */
export type DemoLibraryUseCase = Pick<DemoUseCase, 'id' | 'title' | 'goal' | 'successSignal' | 'outcomeKeys' | 'valueIds' | 'storyIds' | 'questionIds'> & { outcomeLabels: string[] }

/** One published product with all of its demo content. */
export interface DemoLibraryProduct extends DemoProductRef {
  tagline: string
  family: string | null
  moduleLabel: string | null
  closingQuestion: string
  /** Use cases (v1.547.0), in order: the product's demo told goal first. */
  useCases: DemoLibraryUseCase[]
  steps: DemoStep[]
  discovery: DemoDiscoveryQuestion[]
  objections: DemoObjection[]
  competitors: DemoCompetitorCard[]
  /** Rescue Me answers for every product, or linked to this one. */
  rescue: DemoLibraryRescue[]
  /** Script libraries (v1.543.0): approved items for every product, or naming this one. */
  valueStatements: DemoLibraryValueStatement[]
  stories: DemoLibraryStory[]
  openQuestions: DemoLibraryOpenQuestion[]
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

/** How many pieces of content a product has (each use case, step, question, objection, card, answer, value statement and story counts once). */
export function libraryItemCount(p: DemoLibraryProduct): number {
  return p.useCases.length + p.steps.length + p.discovery.length + p.objections.length + p.competitors.length + p.rescue.length
    + p.valueStatements.length + p.stories.length + p.openQuestions.length + (p.closingQuestion.trim() ? 1 : 0)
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
    useCases: p.useCases.filter((u) => matches(words, [u.title, u.goal, u.successSignal, ...u.outcomeLabels])),
    steps: p.steps.filter((s) => matches(words, stepText(s))),
    discovery: p.discovery.filter((q) => matches(words, [q.question, q.hint, q.groupLabel, ...q.options.flatMap((o) => [o.label, o.impactText])])),
    objections: p.objections.filter((o) => matches(words, [o.question, o.answer])),
    competitors: p.competitors.filter((c) => matches(words, [c.competitor, ...c.points.flatMap((x) => [x.headline, x.detail])])),
    rescue: p.rescue.filter((r) => matches(words, [r.question, r.answer, ...r.keywords])),
    valueStatements: p.valueStatements.filter((v) => matches(words, [v.statement, ...v.painLabels, ...v.outcomeLabels])),
    stories: p.stories.filter((x) => matches(words, [x.title, x.customerProfile, x.situation, x.approach, x.result])),
    openQuestions: p.openQuestions.filter((q) => matches(words, [q.question, q.groupLabel])),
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

// ── Template categories (v1.524.0) ────────────────────────────────────────────
// The library's left column has three categories: System (the read-only
// library of products, with the system Demo Templates), My Templates and Team
// Templates. A template is read here, never changed: it is kept on the Plan a
// Demo form.

/** The categories in the order the column lists them. */
export const DEMO_LIBRARY_CATEGORIES = ['system', 'personal', 'team'] as const
export type DemoLibraryCategory = (typeof DEMO_LIBRARY_CATEGORIES)[number]

/** What the library reads of a Demo Template (a DemoTemplate has all of it). */
export interface DemoLibraryTemplate {
  id: string
  scope: DemoLibraryCategory
  name: string
  description: string
  products: Pick<DemoProductRef, 'id' | 'name'>[]
  roles: string[]
  notes: string
  subtypeName: string | null
}

/** The templates a search finds: every word in the template's name, description, products, roles, Subtype or prep notes. */
export function filterLibraryTemplates<T extends DemoLibraryTemplate>(templates: readonly T[], query: string): T[] {
  const words = libraryWords(query)
  if (words.length === 0) return [...templates]
  return templates.filter((t) => matches(words, [t.name, t.description, t.subtypeName, t.notes, ...t.roles, ...t.products.map((p) => p.name)]))
}

/** Which categories are shown and which are folded: kept in the reader's browser. */
export interface DemoLibraryCategoryPrefs {
  hidden: DemoLibraryCategory[]
  folded: DemoLibraryCategory[]
}

const isCategory = (v: unknown): v is DemoLibraryCategory => typeof v === 'string' && (DEMO_LIBRARY_CATEGORIES as readonly string[]).includes(v)

/** Stored preferences read back safely. At least one category always stays shown. */
export function readLibraryCategoryPrefs(raw: unknown): DemoLibraryCategoryPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { hidden?: unknown; folded?: unknown }
  const list = (v: unknown): DemoLibraryCategory[] => (Array.isArray(v) ? DEMO_LIBRARY_CATEGORIES.filter((c) => v.some((x) => isCategory(x) && x === c)) : [])
  const hidden = list(o.hidden)
  return { hidden: hidden.length >= DEMO_LIBRARY_CATEGORIES.length ? [] : hidden, folded: list(o.folded) }
}

/** Show or hide one category. Hiding the last one shown is refused. */
export function toggleLibraryCategoryShown(prefs: DemoLibraryCategoryPrefs, category: DemoLibraryCategory): DemoLibraryCategoryPrefs {
  if (prefs.hidden.includes(category)) return { ...prefs, hidden: prefs.hidden.filter((c) => c !== category) }
  if (prefs.hidden.length >= DEMO_LIBRARY_CATEGORIES.length - 1) return prefs
  return { ...prefs, hidden: DEMO_LIBRARY_CATEGORIES.filter((c) => c === category || prefs.hidden.includes(c)) }
}

/**
 * A template's demo as the library shows it: the content of its products that
 * the team has published, in the template's order, one after the other. A
 * Rescue Me answer shared by two products is listed once. Products the team
 * cannot demo are named in `missing`.
 */
export function libraryTemplateContent(template: Pick<DemoLibraryTemplate, 'products'> & { script?: readonly DemoScriptItem[] }, library: readonly DemoLibraryProduct[]): {
  /** Whether the steps follow the template's script (v1.571.0): its use cases in its order, unticked steps out. */
  scripted: boolean
  products: DemoLibraryProduct[]
  missing: string[]
  useCases: DemoLibraryUseCase[]
  steps: DemoStep[]
  discovery: DemoDiscoveryQuestion[]
  closingQuestions: { productId: string; productName: string; question: string }[]
  objections: DemoObjection[]
  competitors: DemoCompetitorCard[]
  rescue: DemoLibraryRescue[]
  valueStatements: DemoLibraryValueStatement[]
  stories: DemoLibraryStory[]
  openQuestions: DemoLibraryOpenQuestion[]
} {
  const products = template.products.flatMap((ref) => library.filter((p) => p.id === ref.id))
  const seen = new Set<string>()
  // Content kept for All products is listed under every product, so it is taken once here.
  const once = <T extends { id: string }>(rows: T[]): T[] => { const had = new Set<string>(); return rows.filter((r) => (had.has(r.id) ? false : (had.add(r.id), true))) }
  const allSteps = once(products.flatMap((p) => p.steps))
  // A template with a script lists the steps a demo planned from it would run; no meeting length, so nothing else is cut.
  const plan = buildDemoPlan(products.map((p) => p.id), allSteps, null, template.script ?? [])
  return {
    scripted: plan.scripted,
    products,
    missing: template.products.filter((ref) => !products.some((p) => p.id === ref.id)).map((ref) => ref.name),
    useCases: once(products.flatMap((p) => p.useCases)),
    steps: plan.scripted ? plan.steps : allSteps,
    discovery: once(products.flatMap((p) => p.discovery)),
    closingQuestions: products.filter((p) => p.closingQuestion.trim()).map((p) => ({ productId: p.id, productName: p.name, question: p.closingQuestion })),
    objections: once(products.flatMap((p) => p.objections)),
    competitors: once(products.flatMap((p) => p.competitors)),
    rescue: products.flatMap((p) => p.rescue).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))),
    valueStatements: once(products.flatMap((p) => p.valueStatements)),
    stories: once(products.flatMap((p) => p.stories)),
    openQuestions: once(products.flatMap((p) => p.openQuestions)),
  }
}
