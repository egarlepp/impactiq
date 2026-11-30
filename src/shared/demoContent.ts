// Demo content that hangs off a product as an ordered list (Admin → Demo
// Content): discovery questions and objections. Demo steps are in demoSteps.ts.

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

export interface DemoDiscoveryQuestion {
  id: string
  productId: string
  position: number
  question: string
  hint: string
  options: DiscoveryOption[]
  updatedAt: string
}

export interface DemoObjection {
  id: string
  productId: string
  position: number
  question: string
  answer: string
  updatedAt: string
}

export const DEMO_QUESTION_MAX = 500
export const DEMO_HINT_MAX = 1000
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

/** Why a cleaned list of answer options can't be saved, or null when it can. */
export function discoveryOptionsProblem(options: readonly DiscoveryOption[]): DiscoveryOptionsProblem | null {
  if (options.length < DISCOVERY_OPTIONS_MIN) return 'too_few'
  if (options.length > DISCOVERY_OPTIONS_MAX) return 'too_many'
  if (new Set(options.map((o) => o.label.toLowerCase())).size !== options.length) return 'duplicate'
  return null
}
