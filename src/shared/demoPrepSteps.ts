import type { WithApproval } from './demoApproval.js'

// Playbooks → Before You Share (v1.638.0, docs/demos.md): the checklist the Green room shows
// after Start Demo, before the presenter shares their screen. A step is for every demo or for
// demos of chosen products, and follows the approval rule pains use (kind `prep_steps`).
//
// Every install starts with the base steps (migration 0255). A base step has a `key` and no
// stored label: its text is `demos.prep_step.<key>`, so it reads in the reader's language.
// Rewording one stores a label, which then wins. A base step someone deletes stays deleted.
// Ticks are never stored: the checklist is a reminder, not a record.

export const BASE_PREP_STEPS = ['notifications', 'windows', 'product'] as const

export const PREP_STEP_LABEL_MAX = 120
/** Most steps in the whole list. */
export const PREP_STEPS_MAX = 100

/** One step as the Playbooks routes send it. */
export interface DemoPrepStep extends WithApproval {
  id: string
  /** A base step's key; null for steps people added. */
  key: string | null
  /** Null on a base step that was never reworded: show `demos.prep_step.<key>`. */
  label: string | null
  allProducts: boolean
  productIds: string[]
  position: number
  updatedAt: string
}

/** One step as the Green room shows it. */
export interface DemoRunCheck {
  id: string
  key: string | null
  label: string | null
  /** The demo's products the step is for; empty for a step for every demo. */
  products: string[]
}

/** The text to show: the stored label, else the base step's locale string. */
export function prepStepText(step: Pick<DemoPrepStep, 'key' | 'label'>, t: (key: string) => string): string {
  if (step.label) return step.label
  return step.key ? t(`demos.prep_step.${step.key}`) : ''
}

/**
 * The checklist for a demo of these products, in list order. A step whose products were all
 * deleted is for nothing, never for every demo.
 */
export function checksForProducts(
  steps: readonly Pick<DemoPrepStep, 'id' | 'key' | 'label' | 'allProducts' | 'productIds'>[],
  products: readonly { id: string; name: string }[],
): DemoRunCheck[] {
  return steps.flatMap((s) => {
    const names = s.allProducts ? [] : products.filter((p) => s.productIds.includes(p.id)).map((p) => p.name)
    return s.allProducts || names.length > 0 ? [{ id: s.id, key: s.key, label: s.label, products: names }] : []
  })
}
