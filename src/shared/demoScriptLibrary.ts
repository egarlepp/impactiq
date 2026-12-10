// Script libraries (v1.543.0, docs/demos.md): what a demo script draws on
// beside the steps. Written once in Playbooks → Build The Script and picked by
// a Use Case, so the same claim, story or question reads the same everywhere.
//
// - Open-Ended Questions: asked aloud while showing something, to get the
//   buyer talking. Listed under optional headings.
// - Value Statements: what the buyer gains, as a business or a technology
//   statement, tied to the pains it answers and the outcomes it serves.
// - Stories: a customer story with no names: who they are, the situation,
//   what they did and the result.
//
// Each item is for every product (`allProducts`) or the products it names,
// like a pain, and follows the approval rule (src/shared/demoApproval.ts).
import type { ContentApproval } from './demoApproval.js'
import type { QuestionAsk } from './demoQuestionLinks.js'

export interface ScriptLibraryItem {
  id: string
  allProducts: boolean
  productIds: string[]
  /** Sent by the Playbooks routes only. */
  approval?: ContentApproval
  updatedAt: string
}

export interface DemoOpenQuestion extends ScriptLibraryItem {
  question: string
  /** Optional heading the question is listed under. */
  groupLabel: string
  /** Ask During (src/shared/demoQuestionLinks.ts): the use cases and steps it is tied to. Sent by the Playbooks routes only. */
  askDuring?: QuestionAsk[]
}

export const VALUE_KINDS = ['business', 'technology'] as const
export type ValueKind = (typeof VALUE_KINDS)[number]

export function isValueKind(v: unknown): v is ValueKind {
  return typeof v === 'string' && (VALUE_KINDS as readonly string[]).includes(v)
}

export interface DemoValueStatement extends ScriptLibraryItem {
  statement: string
  kind: ValueKind
  /** Pains (Playbooks → Pains) this statement answers. */
  painIds: string[]
  /** Built-in outcomes (EXPECTED_OUTCOME_KEYS) it serves. */
  outcomeKeys: string[]
  /** Added outcomes (Playbooks → Outcomes) it serves. */
  outcomeIds: string[]
}

export interface DemoStory extends ScriptLibraryItem {
  title: string
  /** Who the customer is, without naming them: "A regional bank, 4,000 people". */
  customerProfile: string
  situation: string
  approach: string
  result: string
}

export const OPEN_QUESTION_MAX = 300
export const OPEN_QUESTION_GROUP_MAX = 80
export const VALUE_STATEMENT_MAX = 500
export const VALUE_LINKS_MAX = 30
export const STORY_PROFILE_MAX = 200
export const STORY_TEXT_MAX = 2000
/** The most items one library holds. */
export const SCRIPT_LIBRARY_MAX = 500
/** The most questions one Add Starter Questions click sends. */
export const OPEN_QUESTION_STARTER_MAX = 20

/** The fields of a story below its title, in the order they are shown. */
export const STORY_FIELDS = ['customerProfile', 'situation', 'approach', 'result'] as const
export type StoryField = (typeof STORY_FIELDS)[number]

/** Items for any of these products: the ones naming one of them, then the ones for every product. An item left with no product is never offered. */
export function libraryItemsForProducts<T extends Pick<ScriptLibraryItem, 'allProducts' | 'productIds'>>(items: readonly T[], productIds: readonly string[]): T[] {
  const wanted = new Set(productIds)
  return [
    ...items.filter((i) => !i.allProducts && i.productIds.some((id) => wanted.has(id))),
    ...items.filter((i) => i.allProducts),
  ]
}

/** Items under their headings: headings A to Z, items with no heading last. Order inside a heading is kept. */
export function groupByHeading<T extends { groupLabel: string }>(items: readonly T[]): { label: string; items: T[] }[] {
  const groups = new Map<string, { label: string; items: T[] }>()
  for (const item of items) {
    const label = item.groupLabel.trim()
    const key = label.toLowerCase()
    const group = groups.get(key) ?? { label, items: [] }
    group.items.push(item)
    groups.set(key, group)
  }
  const all = [...groups.values()]
  return [
    ...all.filter((g) => g.label !== '').sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })),
    ...all.filter((g) => g.label === ''),
  ]
}

/** Value statements with the business ones first, each kind in the order given. */
export function valueStatementsByKind<T extends { kind: ValueKind }>(items: readonly T[]): Record<ValueKind, T[]> {
  return { business: items.filter((i) => i.kind === 'business'), technology: items.filter((i) => i.kind === 'technology') }
}
