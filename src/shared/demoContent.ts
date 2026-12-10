import type { ContentApproval } from './demoApproval.js'
import type { QuestionAsk } from './demoQuestionLinks.js'
// Demo content written under Playbooks → Demo Content: discovery questions,
// objections and competitor cards (each a product's ordered list) and Rescue Me
// answers (for one, several or every product). Demo steps are in demoSteps.ts.

/** What an answer means for the demo: good news, a risk to handle, or just context. */
export const DISCOVERY_IMPACT_TYPES = ['ok', 'warn', 'info'] as const
export type DiscoveryImpactType = (typeof DISCOVERY_IMPACT_TYPES)[number]

export function isDiscoveryImpactType(v: unknown): v is DiscoveryImpactType {
  return typeof v === 'string' && (DISCOVERY_IMPACT_TYPES as readonly string[]).includes(v)
}

export interface DiscoveryOption {
  /** The answer the presenter picks ("Spreadsheets"). */
  label: string
  impactType: DiscoveryImpactType
  /** What that answer means for the demo ("Lead with the import step"). */
  impactText: string
}

/** The `productId` a Playbooks page sends for content kept for every product (stored as a null product). */
export const ALL_PRODUCTS_ID = 'all'

/**
 * A choice question has answers to pick from and is asked in Quick discovery.
 * An open question is asked aloud (to validate what was just shown) and keeps no answer.
 */
export const DISCOVERY_KINDS = ['choice', 'open'] as const
export type DiscoveryKind = (typeof DISCOVERY_KINDS)[number]

export function isDiscoveryKind(v: unknown): v is DiscoveryKind {
  return typeof v === 'string' && (DISCOVERY_KINDS as readonly string[]).includes(v)
}

export interface DemoDiscoveryQuestion {
  id: string
  /** null = for every product (v1.541.0). */
  productId: string | null
  position: number
  kind: DiscoveryKind
  /** An optional heading the question is listed under ("Value / Impact"). */
  groupLabel: string
  question: string
  hint: string
  /** Empty for an open question. */
  options: DiscoveryOption[]
  /** Ask During (src/shared/demoQuestionLinks.ts): the use cases and steps it is tied to. Left out where the reader has no use for it. */
  askDuring?: QuestionAsk[]
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

export interface DemoObjection {
  id: string
  /** null = for every product (v1.541.0). */
  productId: string | null
  position: number
  question: string
  answer: string
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

export const DEMO_QUESTION_MAX = 500
export const DEMO_HINT_MAX = 1000
export const DISCOVERY_GROUP_LABEL_MAX = 80
/** The most questions one Add Starter Questions click can send. */
export const DISCOVERY_STARTER_MAX = 60
export const DISCOVERY_OPTION_LABEL_MAX = 200
export const DISCOVERY_OPTION_IMPACT_MAX = 1000
export const DISCOVERY_OPTIONS_MIN = 2
export const DISCOVERY_OPTIONS_MAX = 12
export const DEMO_OBJECTION_ANSWER_MAX = 5000
/** The most discovery questions or objections one product can have. */
export const DEMO_CONTENT_PER_PRODUCT_MAX = 100

/** Trims each answer option and drops any with no label. */
export function cleanDiscoveryOptions(list: readonly Partial<DiscoveryOption>[]): DiscoveryOption[] {
  return list
    .map((o) => ({
      label: (o.label ?? '').trim(),
      impactType: isDiscoveryImpactType(o.impactType) ? o.impactType : 'info' as const,
      impactText: (o.impactText ?? '').trim(),
    }))
    .filter((o) => o.label !== '')
}

export type DiscoveryOptionsProblem = 'too_few' | 'too_many' | 'duplicate'

/** Open questions to ask aloud, in their headings: first seen heading first, no heading last. */
export function groupOpenQuestions<T extends { kind: DiscoveryKind; groupLabel: string }>(questions: readonly T[]): { label: string; items: T[] }[] {
  const groups = new Map<string, T[]>()
  for (const q of questions) {
    if (q.kind !== 'open') continue
    const label = q.groupLabel.trim()
    groups.set(label, [...(groups.get(label) ?? []), q])
  }
  const named = [...groups.entries()].filter(([label]) => label !== '')
  const loose = groups.get('')
  return [...named, ...(loose ? [['', loose] as [string, T[]]] : [])].map(([label, items]) => ({ label, items }))
}

/** Why a cleaned list of answer options can't be saved, or null when it can. */
export function discoveryOptionsProblem(options: readonly DiscoveryOption[]): DiscoveryOptionsProblem | null {
  if (options.length < DISCOVERY_OPTIONS_MIN) return 'too_few'
  if (options.length > DISCOVERY_OPTIONS_MAX) return 'too_many'
  if (new Set(options.map((o) => o.label.toLowerCase())).size !== options.length) return 'duplicate'
  return null
}

// ─── Competitor cards (v1.487.0) ─────────────────────────────────────────────

export interface CompetitorPoint {
  /** The point in a few words ("No per-seat pricing"). */
  headline: string
  /** How to back it up. */
  detail: string
}

export interface DemoCompetitorCard {
  id: string
  /** null = for every product (v1.541.0). */
  productId: string | null
  position: number
  competitor: string
  points: CompetitorPoint[]
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

export const COMPETITOR_NAME_MAX = 200
export const COMPETITOR_POINT_HEADLINE_MAX = 200
export const COMPETITOR_POINT_DETAIL_MAX = 2000
export const COMPETITOR_POINTS_MAX = 20

/** Trims each point and drops any with no headline. */
export function cleanCompetitorPoints(list: readonly Partial<CompetitorPoint>[]): CompetitorPoint[] {
  return list
    .map((p) => ({ headline: (p.headline ?? '').trim(), detail: (p.detail ?? '').trim() }))
    .filter((p) => p.headline !== '')
}

// ─── Rescue Me answers (v1.487.0) ────────────────────────────────────────────

export interface DemoRescueAnswer {
  id: string
  question: string
  answer: string
  keywords: string[]
  /** True when the answer is for every product; `productIds` is then empty. */
  allProducts: boolean
  /**
   * The products the answer is for when it is not for every product. Empty
   * there means its products were deleted: the answer is kept but not offered.
   */
  productIds: string[]
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

export const RESCUE_ANSWER_MAX = 5000
export const RESCUE_KEYWORD_MAX = 60
export const RESCUE_KEYWORDS_MAX = 20
/** The most Rescue Me answers an install can hold. */
export const RESCUE_ANSWERS_MAX = 2000

/** Lower-cases and trims keywords, drops blanks and repeats. */
export function cleanRescueKeywords(list: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of list) {
    const k = raw.trim().toLowerCase().replace(/\s+/g, ' ')
    if (k && !out.includes(k)) out.push(k)
  }
  return out
}

/** Splits what an admin typed ("pricing, per seat; licence") into keywords. */
export function parseRescueKeywords(text: string): string[] {
  return cleanRescueKeywords(text.split(/[,;\n]/))
}

const RESCUE_STOP_WORDS = new Set(['a', 'an', 'the', 'is', 'it', 'to', 'of', 'and', 'or', 'do', 'does', 'can', 'we', 'you', 'i', 'in', 'on', 'for', 'with', 'how', 'what'])

function rescueWords(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !RESCUE_STOP_WORDS.has(w))
}

/**
 * How well an answer fits what was asked: a keyword phrase found whole in the
 * query counts 1, each overlapping word 0.3, averaged over the keywords. An
 * answer with no keywords is matched on the words of its own question.
 */
export function rescueScore(entry: Pick<DemoRescueAnswer, 'keywords' | 'question'>, query: string): number {
  const q = query.toLowerCase().trim()
  const qWords = rescueWords(q)
  const keywords = entry.keywords.length > 0 ? entry.keywords : rescueWords(entry.question)
  if (!q || keywords.length === 0 || qWords.length === 0) return 0
  let hits = 0
  for (const keyword of keywords) {
    const k = keyword.toLowerCase()
    if (q.includes(k)) hits += 1
    for (const part of rescueWords(k)) {
      if (qWords.some((w) => w === part || (w.length > 3 && part.length > 3 && (w.includes(part) || part.includes(w))))) hits += 0.3
    }
  }
  return hits / keywords.length
}

/** The answers for a product (its own and the ones for every product) that fit the query, best first. */
export function searchRescueAnswers<T extends Pick<DemoRescueAnswer, 'keywords' | 'question' | 'allProducts' | 'productIds'>>(
  entries: readonly T[], productId: string | null, query: string, limit = 3,
): { entry: T; score: number }[] {
  return entries
    .filter((e) => e.allProducts || (productId !== null && e.productIds.includes(productId)))
    .map((entry) => ({ entry, score: rescueScore(entry, query) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

// --- Demo personas and pains (v1.488.0) --------------------------------------

/**
 * A Demo Persona (v1.540.0; Demo Role before, and still `role` in the API and database): a
 * typical person on the call. Picked when planning a demo; `groupLabel` is the heading it is
 * listed under ('' = none). `goals`, `context` and `frustrations` are its profile ('' = not written).
 */
export interface DemoRole {
  id: string
  label: string
  groupLabel: string
  goals: string
  context: string
  frustrations: string
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

/**
 * The problem a demo is aimed at. It is for every product (`allProducts`) or
 * for the products in `productIds`; one with neither is not offered.
 */
export interface DemoPain {
  id: string
  label: string
  allProducts: boolean
  productIds: string[]
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

/**
 * An outcome a team added in Playbooks → Outcomes (v1.537.0): what a demo is
 * expected to lead to, beyond the built-in list (EXPECTED_OUTCOME_KEYS). Scoped
 * like a pain; offer them with painsForProducts().
 */
export type DemoOutcome = DemoPain

/** An added outcome as a demo or a Demo Template keeps it: the wording stays when the outcome is deleted. */
export interface DemoCustomOutcome {
  id: string
  label: string
}

/** The most added outcomes one demo or template can pick. */
export const DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX = 20

/** Stored added outcomes, read defensively: well-formed entries only, one per id. */
export function cleanCustomOutcomes(raw: unknown): DemoCustomOutcome[] {
  if (!Array.isArray(raw)) return []
  const out: DemoCustomOutcome[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { id, label } = item as { id?: unknown; label?: unknown }
    if (typeof id !== 'string' || typeof label !== 'string' || label.trim() === '') continue
    if (out.some((o) => o.id === id)) continue
    out.push({ id, label })
    if (out.length >= DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX) break
  }
  return out
}

/**
 * The added outcomes to store for the ids a save picked: an outcome that still
 * exists takes its current wording, one deleted since keeps the wording it was
 * saved with, and an id that is neither is dropped.
 */
export function resolveCustomOutcomes(ids: readonly string[], current: ReadonlyMap<string, string>, before: readonly DemoCustomOutcome[]): DemoCustomOutcome[] {
  const kept = new Map(before.map((o) => [o.id, o.label]))
  const out: DemoCustomOutcome[] = []
  for (const id of ids) {
    if (out.some((o) => o.id === id)) continue
    const label = current.get(id) ?? kept.get(id)
    if (label !== undefined) out.push({ id, label })
    if (out.length >= DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX) break
  }
  return out
}

export const DEMO_LABEL_MAX = 200
export const DEMO_ROLE_GROUP_MAX = 100
/** The longest goals, context or frustrations text on a persona. */
export const DEMO_PERSONA_TEXT_MAX = 2000
/** The three profile fields of a persona, in the order they are shown. */
export const DEMO_PERSONA_FIELDS = ['goals', 'context', 'frustrations'] as const
export type DemoPersonaField = (typeof DEMO_PERSONA_FIELDS)[number]

/** True when the persona has any profile text. */
export function personaHasProfile(p: Pick<DemoRole, DemoPersonaField>): boolean {
  return DEMO_PERSONA_FIELDS.some((f) => p[f].trim() !== '')
}

/**
 * The personas named by a demo's role labels, in the demo's order, matched by name without
 * case. Labels with no persona (typed under Other, or since deleted) and personas with no
 * profile are left out.
 */
export function personasForLabels<T extends Pick<DemoRole, 'label' | DemoPersonaField>>(personas: readonly T[], labels: readonly string[]): T[] {
  const byLabel = new Map(personas.map((p) => [p.label.trim().toLowerCase(), p]))
  const seen = new Set<string>()
  const out: T[] = []
  for (const label of labels) {
    const key = label.trim().toLowerCase()
    const p = byLabel.get(key)
    if (!p || seen.has(key) || !personaHasProfile(p)) continue
    seen.add(key)
    out.push(p)
  }
  return out
}
export const DEMO_ROLES_MAX = 300
export const DEMO_PAINS_MAX = 500
export const DEMO_OUTCOMES_MAX = 500

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })

/** Roles under their headings: headings A to Z, roles A to Z inside each, and roles with no heading last. */
export function groupDemoRoles<T extends Pick<DemoRole, 'label' | 'groupLabel'>>(roles: readonly T[]): { group: string; roles: T[] }[] {
  const groups = new Map<string, { group: string; roles: T[] }>()
  for (const role of roles) {
    const group = role.groupLabel.trim()
    const key = group.toLowerCase()
    const entry = groups.get(key) ?? { group, roles: [] }
    entry.roles.push(role)
    groups.set(key, entry)
  }
  return [...groups.values()]
    .map((g) => ({ group: g.group, roles: [...g.roles].sort((a, b) => byText(a.label, b.label)) }))
    .sort((a, b) => (a.group === '' ? 1 : b.group === '' ? -1 : byText(a.group, b.group)))
}

/**
 * The pains to offer for a demo of these products: the ones written for any of
 * them first, then the ones for every product, each A to Z. A pain left with no
 * product is never offered.
 */
export function painsForProducts<T extends Pick<DemoPain, 'label' | 'allProducts' | 'productIds'>>(pains: readonly T[], productIds: readonly string[]): T[] {
  const wanted = new Set(productIds)
  const specific = pains.filter((p) => !p.allProducts && p.productIds.some((id) => wanted.has(id)))
  const general = pains.filter((p) => p.allProducts)
  const sort = (list: T[]) => [...list].sort((a, b) => byText(a.label, b.label))
  return [...sort(specific), ...sort(general)]
}
