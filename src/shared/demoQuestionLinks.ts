// Ask During (v1.584.0, docs/demos.md): where a question is asked in a demo. A Discovery Question
// or an Open-Ended Question can be tied in Playbooks to whole Use Cases, to single steps, or to
// nothing. Tied, the presenter view shows it exactly there; with no tie a Discovery Question is
// still matched to steps by its wording (src/shared/demoRunFolds.ts), as before.

/** One place a question is asked: a whole use case (`stepId` null) or one of its steps. */
export interface QuestionAsk {
  /** The use case; for a step, the use case the step belongs to. */
  useCaseId: string
  stepId: string | null
}

/** The most places one question is tied to. */
export const QUESTION_ASKS_MAX = 60

/** Each place once; a step of a use case that is tied whole is dropped, since the use case covers it. */
export function cleanQuestionAsks(list: readonly QuestionAsk[]): QuestionAsk[] {
  const whole = new Set(list.filter((a) => a.stepId === null).map((a) => a.useCaseId))
  const seen = new Set<string>()
  const out: QuestionAsk[] = []
  for (const a of list) {
    if (a.stepId !== null && whole.has(a.useCaseId)) continue
    const key = a.stepId ?? `u:${a.useCaseId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ useCaseId: a.useCaseId, stepId: a.stepId })
  }
  return out
}

/** Whether a question tied to these places is asked at a step: the step itself, or its whole use case. */
export function askedAtStep(asks: readonly QuestionAsk[] | undefined, step: { id: string; useCaseId?: string | null } | null): boolean {
  if (!asks || !step) return false
  return asks.some((a) => (a.stepId === null ? a.useCaseId === (step.useCaseId ?? null) : a.stepId === step.id))
}

/** What the Ask During picker offers: a product's use cases, each with its steps in order. */
export interface AskTargetProduct {
  productId: string
  productName: string
  useCases: { id: string; title: string; steps: { id: string; title: string }[] }[]
}

/** The products a question's own scope lets it be tied in: every product (the use cases kept for All products too, listed under ALL_PRODUCTS_ID), or the ones it names. */
export function askTargetsInScope(targets: readonly AskTargetProduct[], scope: { allProducts: boolean; productIds: readonly string[] }): AskTargetProduct[] {
  return targets.filter((p) => p.useCases.length > 0 && (scope.allProducts || scope.productIds.includes(p.productId)))
}

/** The ties that the offered targets still hold: one to a use case or step that is gone, or outside the scope, is left out. */
export function asksInTargets(asks: readonly QuestionAsk[], targets: readonly AskTargetProduct[]): QuestionAsk[] {
  const steps = new Map(targets.flatMap((p) => p.useCases.flatMap((u) => u.steps.map((s) => [s.id, u.id] as const))))
  const useCases = new Set(targets.flatMap((p) => p.useCases.map((u) => u.id)))
  return cleanQuestionAsks(asks.filter((a) => (a.stepId === null ? useCases.has(a.useCaseId) : steps.get(a.stepId) === a.useCaseId)))
}

/** Each tie as words, in the targets' own order: "Use case" or "Use case › Step". */
export function askLabels(asks: readonly QuestionAsk[], targets: readonly AskTargetProduct[]): string[] {
  const labels: string[] = []
  for (const p of targets) {
    for (const u of p.useCases) {
      if (asks.some((a) => a.stepId === null && a.useCaseId === u.id)) { labels.push(u.title); continue }
      for (const s of u.steps) if (asks.some((a) => a.stepId === s.id)) labels.push(`${u.title} › ${s.title}`)
    }
  }
  return labels
}

/** Ticks or unticks a whole use case. Ticking it drops its single steps. */
export function toggleUseCaseAsk(asks: readonly QuestionAsk[], useCaseId: string): QuestionAsk[] {
  const on = asks.some((a) => a.stepId === null && a.useCaseId === useCaseId)
  const rest = asks.filter((a) => a.useCaseId !== useCaseId)
  return on ? rest : [...rest, { useCaseId, stepId: null }]
}

/** Ticks or unticks one step. Nothing changes while its whole use case is ticked. */
export function toggleStepAsk(asks: readonly QuestionAsk[], useCaseId: string, stepId: string): QuestionAsk[] {
  if (asks.some((a) => a.stepId === null && a.useCaseId === useCaseId)) return [...asks]
  return asks.some((a) => a.stepId === stepId) ? asks.filter((a) => a.stepId !== stepId) : [...asks, { useCaseId, stepId }]
}
