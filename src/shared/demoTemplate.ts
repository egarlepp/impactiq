// Demo Templates (docs/demos.md): what the Plan a Demo form chooses, kept so a
// demo can start from it. A template is personal (only its owner), a team's
// (everyone on the team; its leaders manage it) or system-wide (every team;
// App Admins manage it). A template never holds the meeting time, the activity
// or attached notes: those belong to one demo.
import type { DemoCustomOutcome, DemoOutcome, DemoPain } from './demoContent.js'
import { painsForProducts } from './demoContent.js'
import { scriptForProducts, type DemoScriptItem } from './demoScript.js'
import { demoSubtypeByName, type DemoProductRef, type DemoSubtypeOption, type ExpectedOutcomeKey } from './demoRecord.js'

export const DEMO_TEMPLATE_SCOPES = ['personal', 'team', 'system'] as const
export type DemoTemplateScope = (typeof DEMO_TEMPLATE_SCOPES)[number]

export const DEMO_TEMPLATE_NAME_MAX = 120
export const DEMO_TEMPLATE_DESCRIPTION_MAX = 300
/** The most templates one person, one team or the system can keep. */
export const DEMO_TEMPLATES_PER_SCOPE_MAX = 50

export interface DemoTemplate {
  id: string
  scope: DemoTemplateScope
  /** The team of a team template; null for personal and system ones. */
  teamId: string | null
  teamName: string | null
  name: string
  description: string
  /** The products in the order chosen. One deleted since is gone from the list. */
  products: DemoProductRef[]
  meetingMinutes: number | null
  painId: string | null
  roles: string[]
  expectedOutcomes: ExpectedOutcomeKey[]
  expectedOutcomeOther: string
  customOutcomes: DemoCustomOutcome[]
  /** Questions still waiting for approval that the template asks: ids, like a demo's discoveryAdded (v1.538.0). */
  discoveryAdded: string[]
  /** The script of the demo the template was saved from (v1.570.0). */
  script: DemoScriptItem[]
  notes: string
  /** A Subtype by name: each team has its own Subtypes, so applying picks the team's one of that name. */
  subtypeName: string | null
  /** True when the caller may change or delete it. */
  canManage: boolean
  updatedAt: string
}

/** What a template sets on the Plan a Demo form. */
export interface DemoTemplateChoices {
  productIds: string[]
  meetingMinutes: number | null
  painId: string | null
  roles: string[]
  expectedOutcomes: ExpectedOutcomeKey[]
  expectedOutcomeOther: string
  /** The template's added outcomes that still apply to the products that remain. */
  customOutcomeIds: string[]
  /** The template's added questions that still exist for the products that remain. */
  discoveryAdded: string[]
  /** The template's script, kept to the use cases on offer for the products that remain. */
  script: DemoScriptItem[]
  notes: string
  /** The team's Subtype of the template's name; null when the template names none or the team has no such Subtype. */
  subtypeId: string | null
  /** Template products the team cannot plan with (retired, or another team's): left out. */
  skippedProducts: string[]
}

/**
 * A template's choices for one team's form. Products the team cannot plan
 * with are left out and named in skippedProducts; a pain that does not apply
 * to the products that remain is dropped. keepMinutes is the meeting length
 * to keep instead of the template's (a demo planned from a meeting keeps the
 * meeting's own length). subtypes are the team's own: the template's Subtype
 * is matched to them by name. questions are the team's discovery questions:
 * an added question is kept only while it exists for a product that remains.
 * useCases are the team's approved use cases: a script item is kept only while
 * its use case is on offer for a product that remains.
 */
export function demoTemplateChoices(
  template: Pick<DemoTemplate, 'products' | 'meetingMinutes' | 'painId' | 'roles' | 'expectedOutcomes' | 'expectedOutcomeOther' | 'notes'> & { subtypeName?: string | null; customOutcomes?: readonly DemoCustomOutcome[]; discoveryAdded?: readonly string[]; script?: readonly DemoScriptItem[] },
  plannableProductIds: readonly string[],
  pains: readonly DemoPain[],
  maxProducts: number,
  keepMinutes?: number | null,
  subtypes: readonly Pick<DemoSubtypeOption, 'id' | 'name'>[] = [],
  outcomes: readonly DemoOutcome[] = [],
  questions: readonly { id: string; productId: string | null }[] = [],
  useCases: readonly { id: string; productId: string | null }[] = [],
): DemoTemplateChoices {
  const usable = template.products.filter((p) => plannableProductIds.includes(p.id))
  const productIds = usable.slice(0, maxProducts).map((p) => p.id)
  const skippedProducts = template.products.filter((p) => !productIds.includes(p.id)).map((p) => p.name)
  const painOk = template.painId !== null && painsForProducts([...pains], productIds).some((p) => p.id === template.painId)
  const offered = new Set(painsForProducts([...outcomes], productIds).map((o) => o.id))
  const askable = new Set(questions.filter((q) => q.productId === null || productIds.includes(q.productId)).map((q) => q.id))
  return {
    productIds,
    meetingMinutes: keepMinutes !== undefined ? keepMinutes : template.meetingMinutes,
    painId: painOk ? template.painId : null,
    roles: [...template.roles],
    expectedOutcomes: [...template.expectedOutcomes],
    expectedOutcomeOther: template.expectedOutcomes.includes('other') ? template.expectedOutcomeOther : '',
    customOutcomeIds: (template.customOutcomes ?? []).map((o) => o.id).filter((id) => offered.has(id)),
    discoveryAdded: (template.discoveryAdded ?? []).filter((id) => askable.has(id)),
    script: scriptForProducts(template.script ?? [], useCases, productIds),
    notes: template.notes,
    subtypeId: demoSubtypeByName(subtypes, template.subtypeName)?.id ?? null,
    skippedProducts,
  }
}

/** Templates in the order the picker lists them: personal, then team, then system; each by name. */
export function sortDemoTemplates<T extends Pick<DemoTemplate, 'scope' | 'name'>>(list: readonly T[]): T[] {
  return [...list].sort((a, b) =>
    DEMO_TEMPLATE_SCOPES.indexOf(a.scope) - DEMO_TEMPLATE_SCOPES.indexOf(b.scope) || a.name.localeCompare(b.name))
}
