import type { ContentApproval } from './demoApproval.js'
import type { ExpectedOutcomeKey } from './demoRecord.js'
import type { DemoStep } from './demoSteps.js'

// Use Cases (v1.546.0, Playbooks → Build The Script, docs/demos.md). A use case
// tells part of one product's demo with the end in mind: the goal the buyer
// wants to reach and how they will know it worked come first, then the value,
// the steps that show it, a story and the questions to engage with. Its steps
// are demo steps (src/shared/demoSteps.ts) that point at it; its value
// statements, stories and open-ended questions are picked from the script
// libraries (src/shared/demoScriptLibrary.ts).

export interface DemoUseCase {
  id: string
  productId: string
  position: number
  title: string
  /** What the buyer wants to reach. */
  goal: string
  /** "You'll know it worked when ..." */
  successSignal: string
  /** Built-in outcomes served, in their own order. */
  outcomeKeys: ExpectedOutcomeKey[]
  /** Added outcomes served (Playbooks → Outcomes). */
  outcomeIds: string[]
  valueIds: string[]
  storyIds: string[]
  questionIds: string[]
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

export const USE_CASE_TITLE_MAX = 200
export const USE_CASE_GOAL_MAX = 1000
export const USE_CASE_SIGNAL_MAX = 500
/** The most outcomes, value statements, stories or questions one use case picks, each. */
export const USE_CASE_PICKS_MAX = 20
export const USE_CASES_PER_PRODUCT_MAX = 30

/** The sections of a use case, in the order it is told. */
export const USE_CASE_SECTIONS = ['goal', 'value', 'show', 'story', 'engage'] as const
export type UseCaseSection = (typeof USE_CASE_SECTIONS)[number]

type StepFacts = Pick<DemoStep, 'useCaseId' | 'durationMinutes' | 'optional'>

export interface UseCaseTime {
  steps: number
  /** Minutes of every step. */
  totalMinutes: number
  /** Minutes of the steps that are not optional. */
  requiredMinutes: number
}

/** What a use case's steps add up to: its typical time is the sum of its steps. */
export function useCaseTime(useCaseId: string, steps: readonly StepFacts[]): UseCaseTime {
  let count = 0
  let totalMinutes = 0
  let requiredMinutes = 0
  for (const s of steps) {
    if (s.useCaseId !== useCaseId) continue
    count += 1
    totalMinutes += s.durationMinutes
    if (!s.optional) requiredMinutes += s.durationMinutes
  }
  return { steps: count, totalMinutes, requiredMinutes }
}

/**
 * A product's steps in the order a demo runs them: use case by use case, each
 * use case's steps in their own order, and steps in no use case last. `steps`
 * comes in its stored order, which is kept within each group.
 */
export function stepsInUseCaseOrder<S extends Pick<DemoStep, 'useCaseId'>>(steps: readonly S[], useCaseIds: readonly string[]): S[] {
  const known = new Set(useCaseIds)
  return [
    ...useCaseIds.flatMap((id) => steps.filter((s) => s.useCaseId === id)),
    ...steps.filter((s) => s.useCaseId === null || !known.has(s.useCaseId)),
  ]
}

/** How far a use case is written, for the hint on its card: which sections still have nothing. */
export function emptyUseCaseSections(useCase: Pick<DemoUseCase, 'goal' | 'valueIds' | 'storyIds' | 'questionIds'>, stepCount: number): UseCaseSection[] {
  return [
    ...(useCase.goal.trim() === '' ? ['goal' as const] : []),
    ...(useCase.valueIds.length === 0 ? ['value' as const] : []),
    ...(stepCount === 0 ? ['show' as const] : []),
    ...(useCase.storyIds.length === 0 ? ['story' as const] : []),
    ...(useCase.questionIds.length === 0 ? ['engage' as const] : []),
  ]
}
