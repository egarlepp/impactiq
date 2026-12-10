import type { ContentApproval } from './demoApproval.js'
import type { ExpectedOutcomeKey } from './demoRecord.js'
import type { DemoOpenQuestion, DemoStory, DemoValueStatement } from './demoScriptLibrary.js'
import type { DemoStep } from './demoSteps.js'

// Use Cases (v1.547.0, Playbooks → Build The Script, docs/demos.md). A use case
// tells part of one product's demo with the end in mind: the goal the buyer
// wants to reach and how they will know it worked come first, then the value,
// the steps that show it, a story and the questions to engage with. Its steps
// are demo steps (src/shared/demoSteps.ts) that point at it; its value
// statements, stories and open-ended questions are picked from the script
// libraries (src/shared/demoScriptLibrary.ts).

export interface DemoUseCase {
  id: string
  /** The product whose demo it is part of; null when it is kept for All products (v1.585.0). */
  productId: string | null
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

/** What a screen that lists a demo's steps needs of the use case behind them (v1.567.0). */
export type DemoPlanUseCase = Pick<DemoUseCase, 'id' | 'productId' | 'title' | 'goal' | 'successSignal'>

export interface StepGroup<S, U> {
  /** The use case these steps show; null for steps in none, or in one the reader was not sent. */
  useCase: U | null
  /** The index of the group's first step in the list given. */
  start: number
  steps: S[]
}

/**
 * A demo's steps under their use cases, without changing their order: each run
 * of neighbouring steps that share a use case is one group. A use case whose
 * steps are apart (a plan opens and closes with the first product's own steps)
 * gets a group for each run.
 */
export function groupStepsByUseCase<S extends { useCaseId?: string | null }, U extends { id: string }>(steps: readonly S[], useCases: readonly U[]): StepGroup<S, U>[] {
  const byId = new Map(useCases.map((u) => [u.id, u]))
  const groups: StepGroup<S, U>[] = []
  for (const [index, step] of steps.entries()) {
    const useCase = (step.useCaseId ? byId.get(step.useCaseId) : undefined) ?? null
    const last = groups[groups.length - 1]
    if (last && last.useCase === useCase) last.steps.push(step)
    else groups.push({ useCase, start: index, steps: [step] })
  }
  return groups
}

/** Whether any group names a use case: with none, a screen lists the steps as it did before use cases. */
export function hasNamedGroup(groups: readonly StepGroup<unknown, unknown>[]): boolean {
  return groups.some((g) => g.useCase !== null)
}

/**
 * What the presenter reaches for while showing a use case's steps (v1.568.0): the value statements, stories and
 * open-ended questions the use case picked in Playbooks, in the order it picked them. Approved items only.
 */
export interface DemoUseCaseScript {
  useCaseId: string
  values: Pick<DemoValueStatement, 'id' | 'statement' | 'kind'>[]
  stories: Pick<DemoStory, 'id' | 'title' | 'customerProfile' | 'situation' | 'approach' | 'result'>[]
  questions: Pick<DemoOpenQuestion, 'id' | 'question'>[]
  /** Open-ended questions tied to single steps of this use case (Ask During, v1.584.0), each asked at its step only. */
  stepQuestions?: { id: string; question: string; stepId: string }[]
}

/** Whether a script has anything to show. */
export function scriptHasContent(script: Pick<DemoUseCaseScript, 'values' | 'stories' | 'questions' | 'stepQuestions'>): boolean {
  return script.values.length + script.stories.length + script.questions.length + (script.stepQuestions?.length ?? 0) > 0
}

/** The open-ended questions to ask at one step: the use case's own, then the ones tied to that step alone. */
export function scriptQuestionsAtStep(script: Pick<DemoUseCaseScript, 'questions' | 'stepQuestions'>, stepId: string): { id: string; question: string; stepOnly: boolean }[] {
  const own = new Set(script.questions.map((q) => q.id))
  return [
    ...script.questions.map((q) => ({ id: q.id, question: q.question, stepOnly: false })),
    ...(script.stepQuestions ?? []).filter((q) => q.stepId === stepId && !own.has(q.id)).map((q) => ({ id: q.id, question: q.question, stepOnly: true })),
  ]
}

type Scoped = { id: string; allProducts: boolean; productIds: string[] }

/**
 * A use case's picks read from the approved libraries: each id in the order the use case holds it, leaving out an
 * item that is gone, not approved, or no longer offered for the use case's product. A use case kept for All
 * products (null) keeps only what is itself offered for every product.
 */
export function pickForUseCase<T extends Scoped>(ids: readonly string[], items: readonly T[], productId: string | null): T[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  return ids.flatMap((id) => {
    const item = byId.get(id)
    return item && (item.allProducts || (productId !== null && item.productIds.includes(productId))) ? [item] : []
  })
}

/** Whether a use case is told in a demo of these products: one of theirs, or one kept for All products. */
export function useCaseOffered(useCase: { productId: string | null }, productIds: readonly string[]): boolean {
  return useCase.productId === null || productIds.includes(useCase.productId)
}
