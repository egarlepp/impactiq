/**
 * Builds one demo plan from the steps of one or more products, fitted to the meeting length.
 *
 * - Each step has a role. A plan opens with one "opening" step and ends with one "closing" step, both taken
 *   from the first product that has one, so a three-product demo doesn't introduce itself three times.
 *   The other products' opening and closing steps are left out.
 * - With a meeting length, part of the meeting is kept for discovery and questions (reserveMinutesFor),
 *   and main steps are added until the rest is used up. Required steps come before optional ones, and the
 *   products take turns, so every chosen product gets its first steps in before any gets its last.
 * - Kept steps stay in story order: opening, then each product's main steps in its own order (products in
 *   the order chosen), then closing.
 *
 * The meeting length is whatever the calendar meeting is (a 45 or 50 minute invite is planned as such),
 * not one of a fixed set.
 *
 * With a script (v1.570.0, src/shared/demoScript.ts) the middle of the plan is what the presenter picked:
 * the script's use cases in its order, each one's main steps in their own order without the ones unticked.
 * Nothing is cut for time then: a script longer than the meeting shows as over, for the presenter to trim.
 * The main steps the script leaves out are listed as cut with the reason "script" (v1.571.0).
 * The opening and closing are chosen as before. A script naming no use case of these steps counts as none.
 *
 * Steps with no product (v1.585.0) belong to use cases kept for All products. They count as a list of their own
 * that comes before the first product: its opening or closing step is the demo's when it has one, and with no
 * script its main steps are told first and take the first turn when fitting the meeting.
 */

import type { DemoScriptItem } from './demoScript.js'

export const STEP_ROLES = ['opening', 'core', 'closing'] as const
export type StepRole = (typeof STEP_ROLES)[number]

/** Lengths offered when a demo isn't tied to a calendar meeting. */
export const MEETING_LENGTH_PRESETS = [30, 45, 60, 90, 120] as const

export const MIN_MEETING_MINUTES = 10
export const MAX_MEETING_MINUTES = 480

/** The most products one demo can combine. */
export const MAX_DEMO_PRODUCTS = 6

/**
 * A usable meeting length from a calendar meeting's start and end, or null when the meeting has no
 * sensible length (missing or reversed times). Clamped to MIN_MEETING_MINUTES..MAX_MEETING_MINUTES.
 */
export function meetingMinutesBetween(start: Date | string, end: Date | string): number | null {
  const s = start instanceof Date ? start.getTime() : Date.parse(start)
  const e = end instanceof Date ? end.getTime() : Date.parse(end)
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return null
  return clampMeetingMinutes(Math.round((e - s) / 60_000))
}

export function clampMeetingMinutes(minutes: number): number {
  return Math.min(MAX_MEETING_MINUTES, Math.max(MIN_MEETING_MINUTES, Math.round(minutes)))
}

/**
 * Minutes of the meeting kept for discovery, questions and small talk rather than demo steps: a sixth of
 * the meeting (5 of 30, 10 of 60, 20 of 120), never under 5 or over 30, and never more than half of a
 * very short meeting.
 */
export function reserveMinutesFor(meetingMinutes: number): number {
  const sixth = Math.round(meetingMinutes / 6)
  return Math.min(Math.max(5, Math.min(30, sixth)), Math.floor(meetingMinutes / 2))
}

export interface PlanStepInput {
  id: string
  /** Null for a step of a use case kept for All products. */
  productId: string | null
  /** The use case the step shows (src/shared/demoUseCases.ts); read only to follow a script. */
  useCaseId?: string | null
  position: number
  title: string
  durationMinutes: number
  optional: boolean
  role: StepRole
}

/** Why a step is not in the plan; "script" (v1.571.0): the presenter's script does not pick its use case, or unticked the step. */
export type CutReason = 'time' | 'duplicate' | 'script'

export interface DemoPlan<S extends PlanStepInput> {
  steps: S[]
  /** Steps left out, in story order: "duplicate" for another product's opening or closing, "time" to fit the meeting. */
  cut: { step: S; reason: CutReason }[]
  /** Whether the middle of the plan follows the presenter's script (v1.571.0); false when it is fitted to the meeting. */
  scripted: boolean
  /** The meeting length, or null when none was given (then nothing is cut for time). */
  meetingMinutes: number | null
  /** Minutes kept for discovery and questions; 0 without a meeting length. */
  reserveMinutes: number
  /** Minutes available for steps; null without a meeting length. */
  budgetMinutes: number | null
  plannedMinutes: number
}

const sum = (steps: readonly PlanStepInput[]) => steps.reduce((n, s) => n + s.durationMinutes, 0)

export function buildDemoPlan<S extends PlanStepInput>(
  productIds: readonly string[],
  allSteps: readonly S[],
  meetingMinutes: number | null,
  script: readonly DemoScriptItem[] = [],
): DemoPlan<S> {
  // The steps kept for All products are a list of their own, ahead of the first product's.
  const order: (string | null)[] = [...(allSteps.some((s) => s.productId === null) ? [null] : []), ...new Set(productIds)]
  const byProduct = order.map((id) =>
    allSteps.filter((s) => s.productId === id).sort((a, b) => a.position - b.position),
  )
  const cut: { step: S; reason: CutReason }[] = []

  const pick = (role: 'opening' | 'closing'): S | null => {
    let chosen: S | null = null
    for (const steps of byProduct) {
      for (const s of steps.filter((x) => x.role === role)) {
        if (chosen) cut.push({ step: s, reason: 'duplicate' })
        else chosen = s
      }
    }
    return chosen
  }
  const opening = pick('opening')
  const closing = pick('closing')
  const core = byProduct.map((steps) => steps.filter((s) => s.role === 'core'))

  const meeting = meetingMinutes === null ? null : clampMeetingMinutes(meetingMinutes)
  const reserveMinutes = meeting === null ? 0 : reserveMinutesFor(meeting)
  const budgetMinutes = meeting === null ? null : meeting - reserveMinutes
  const kept = new Set<string>()

  const scripted = script.flatMap((item) => {
    const steps = core.flat().filter((s) => s.useCaseId === item.useCaseId)
    return steps.length > 0 ? [steps.filter((s) => !item.skipStepIds.includes(s.id))] : []
  })
  const rank = new Map(allSteps.map((s) => [s.id, order.indexOf(s.productId) * 10_000 + s.position]))
  const inStory = (a: { step: S }, b: { step: S }): number => (rank.get(a.step.id) ?? 0) - (rank.get(b.step.id) ?? 0)

  if (scripted.length > 0) {
    const middle = scripted.flat()
    const shown = new Set(middle.map((s) => s.id))
    // What the script leaves out: the main steps of a use case it does not pick, and the steps it unticked.
    for (const s of core.flat()) if (!shown.has(s.id)) cut.push({ step: s, reason: 'script' })
    cut.sort(inStory)
    const steps = [...(opening ? [opening] : []), ...middle, ...(closing ? [closing] : [])]
    return { steps, cut, scripted: true, meetingMinutes: meeting, reserveMinutes, budgetMinutes, plannedMinutes: sum(steps) }
  }

  if (budgetMinutes === null) {
    for (const steps of core) for (const s of steps) kept.add(s.id)
  } else {
    let used = (opening?.durationMinutes ?? 0) + (closing?.durationMinutes ?? 0)
    // Required steps first, then optional ones; within each, the products take turns in story order.
    for (const optional of [false, true]) {
      const queues = core.map((steps) => steps.filter((s) => s.optional === optional))
      for (let round = 0; queues.some((q) => round < q.length); round++) {
        for (const q of queues) {
          const s = q[round]
          if (s && used + s.durationMinutes <= budgetMinutes) {
            kept.add(s.id)
            used += s.durationMinutes
          }
        }
      }
    }
  }

  const middle: S[] = []
  for (const steps of core) {
    for (const s of steps) {
      if (kept.has(s.id)) middle.push(s)
      else cut.push({ step: s, reason: 'time' })
    }
  }
  const steps = [...(opening ? [opening] : []), ...middle, ...(closing ? [closing] : [])]
  cut.sort(inStory)
  return { steps, cut, scripted: false, meetingMinutes: meeting, reserveMinutes, budgetMinutes, plannedMinutes: sum(steps) }
}

/**
 * A first guess at a step's role for imported content: the first step opens, and the last one closes when its
 * title says so ("Close and Next Steps").
 */
export function guessStepRole(index: number, count: number, title: string): StepRole {
  if (count < 2) return 'core'
  if (index === 0) return 'opening'
  if (index === count - 1 && /close|closing|wrap[- ]up|next steps/i.test(title)) return 'closing'
  return 'core'
}
