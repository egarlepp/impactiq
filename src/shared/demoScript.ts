import type { ExpectedOutcomeKey } from './demoRecord.js'
import { useCaseOffered, type DemoPlanUseCase, type DemoUseCaseScript } from './demoUseCases.js'

// A demo's script (v1.570.0, Plan a Demo → Deliver The Demo, docs/demos.md):
// the use cases picked for this demo, in the order they are shown, each with
// the steps left out of it. An empty script is "not picked": the demo then
// runs every approved use case of its products, as it did before scripts.
// The script holds ids only; a use case or step deleted since is ignored by
// every reader (buildDemoPlan, scriptForProducts), never an error.

export interface DemoScriptItem {
  useCaseId: string
  /** Steps of the use case the presenter unticked: left out of this demo. */
  skipStepIds: string[]
}

/** The most use cases one script holds. */
export const DEMO_SCRIPT_MAX = 40
/** The most steps one script item leaves out. */
export const DEMO_SCRIPT_SKIPS_MAX = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A stored or posted script made safe to read: well-formed ids, each use case once, within the limits. */
export function cleanDemoScript(value: unknown): DemoScriptItem[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: DemoScriptItem[] = []
  for (const raw of value) {
    if (out.length >= DEMO_SCRIPT_MAX) break
    if (typeof raw !== 'object' || raw === null) continue
    const item = raw as { useCaseId?: unknown; skipStepIds?: unknown }
    if (typeof item.useCaseId !== 'string' || !UUID.test(item.useCaseId)) continue
    const id = item.useCaseId.toLowerCase()
    if (seen.has(id)) continue
    seen.add(id)
    const skips = Array.isArray(item.skipStepIds)
      ? [...new Set(item.skipStepIds.filter((s): s is string => typeof s === 'string' && UUID.test(s)).map((s) => s.toLowerCase()))].slice(0, DEMO_SCRIPT_SKIPS_MAX)
      : []
    out.push({ useCaseId: id, skipStepIds: skips })
  }
  return out
}

/**
 * What Plan a Demo's script builder needs of an approved use case: what the
 * screens that list steps already read, what it serves (to recommend it), and
 * the script it picked from the approved libraries (for its context drawer).
 */
export interface DemoScriptUseCase extends DemoPlanUseCase, Pick<DemoUseCaseScript, 'values' | 'stories' | 'questions'> {
  /** Built-in outcomes it serves. */
  outcomeKeys: ExpectedOutcomeKey[]
  /** Approved added outcomes it serves, with their wording. */
  outcomes: { id: string; label: string }[]
  /** Pains its value statements answer. */
  painIds: string[]
}

type StepFacts = { id: string; useCaseId?: string | null; durationMinutes: number; role: string }

/** The script kept to the use cases on offer for the products picked, each item's skips kept to that use case's steps when the steps are given. */
export function scriptForProducts(
  script: readonly DemoScriptItem[],
  useCases: readonly Pick<DemoPlanUseCase, 'id' | 'productId'>[],
  productIds: readonly string[],
  steps?: readonly Pick<StepFacts, 'id' | 'useCaseId'>[],
): DemoScriptItem[] {
  const offered = new Set(useCases.filter((u) => useCaseOffered(u, productIds)).map((u) => u.id))
  return script.filter((i) => offered.has(i.useCaseId)).map((i) => ({
    useCaseId: i.useCaseId,
    skipStepIds: steps ? i.skipStepIds.filter((id) => steps.some((s) => s.id === id && s.useCaseId === i.useCaseId)) : [...i.skipStepIds],
  }))
}

/**
 * The use cases a demo's script tells, in its order: the ones with a main step among the demo's steps. Null when
 * the script names none, which is when the plan is fitted to the meeting instead (buildDemoPlan).
 */
export function scriptedUseCaseIds(script: readonly DemoScriptItem[], steps: readonly Pick<StepFacts, 'useCaseId' | 'role'>[]): string[] | null {
  const ids = script.map((i) => i.useCaseId).filter((id) => steps.some((s) => s.useCaseId === id && s.role === 'core'))
  return ids.length > 0 ? ids : null
}

export interface ScriptItemTime {
  /** Steps the use case shows in the middle of a demo (its opening and closing steps are the demo's own). */
  steps: number
  /** How many of them this demo keeps. */
  kept: number
  /** Minutes of the kept ones. */
  minutes: number
}

/** What one use case adds to a demo's clock, with the steps unticked left out. */
export function scriptItemTime(useCaseId: string, steps: readonly StepFacts[], skipStepIds: readonly string[] = []): ScriptItemTime {
  const mine = steps.filter((s) => s.useCaseId === useCaseId && s.role === 'core')
  const kept = mine.filter((s) => !skipStepIds.includes(s.id))
  return { steps: mine.length, kept: kept.length, minutes: kept.reduce((n, s) => n + s.durationMinutes, 0) }
}

/** What the demo is shaped around, as Shape The Demo holds it. */
export interface ScriptRecommendFor {
  painId: string | null
  outcomeKeys: readonly string[]
  outcomeIds: readonly string[]
}

/**
 * Whether a use case is recommended for this demo: it serves an outcome the
 * demo expects, or one of its value statements answers the demo's pain. Read
 * from the links kept in Playbooks; never an AI call.
 */
export function isRecommendedUseCase(useCase: Pick<DemoScriptUseCase, 'outcomeKeys' | 'outcomes' | 'painIds'>, shape: ScriptRecommendFor): boolean {
  return (shape.painId !== null && useCase.painIds.includes(shape.painId))
    || useCase.outcomeKeys.some((k) => shape.outcomeKeys.includes(k))
    || useCase.outcomes.some((o) => shape.outcomeIds.includes(o.id))
}

/** The script with a use case added at `index` (the end when left out); one already in it is moved there. */
export function scriptWith(script: readonly DemoScriptItem[], useCaseId: string, index?: number): DemoScriptItem[] {
  const existing = script.find((i) => i.useCaseId === useCaseId)
  const rest = script.filter((i) => i.useCaseId !== useCaseId)
  if (!existing && rest.length >= DEMO_SCRIPT_MAX) return [...script]
  const from = script.findIndex((i) => i.useCaseId === useCaseId)
  // Dropping below its own place: the list is one shorter once it is lifted out.
  const target = index === undefined ? rest.length : Math.max(0, Math.min(rest.length, from !== -1 && from < index ? index - 1 : index))
  return [...rest.slice(0, target), existing ?? { useCaseId, skipStepIds: [] }, ...rest.slice(target)]
}

export function scriptWithout(script: readonly DemoScriptItem[], useCaseId: string): DemoScriptItem[] {
  return script.filter((i) => i.useCaseId !== useCaseId)
}

/** The script with one item moved up (-1) or down (+1); unchanged at either end. */
export function scriptMoved(script: readonly DemoScriptItem[], useCaseId: string, by: -1 | 1): DemoScriptItem[] {
  const from = script.findIndex((i) => i.useCaseId === useCaseId)
  const to = from + by
  if (from === -1 || to < 0 || to >= script.length) return [...script]
  const next = [...script]
  ;[next[from], next[to]] = [next[to]!, next[from]!]
  return next
}

/** The script with one step of one item ticked or unticked. */
export function scriptWithStep(script: readonly DemoScriptItem[], useCaseId: string, stepId: string, shown: boolean): DemoScriptItem[] {
  return script.map((i) => {
    if (i.useCaseId !== useCaseId) return i
    const skips = i.skipStepIds.filter((id) => id !== stepId)
    return { useCaseId, skipStepIds: shown ? skips : [...skips, stepId].slice(0, DEMO_SCRIPT_SKIPS_MAX) }
  })
}
