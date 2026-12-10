import type { ContentApproval } from './demoApproval.js'
// Demo steps: the steps of one product's demo, in order (Playbooks → Demo Content
// → Demo Steps). Each says what to say (talk track), what to do on screen
// (do steps), the points to land and a question to check in with. The plan
// builder (demoPlan.ts) picks from them to fit a meeting.
import { STEP_ROLES, type StepRole } from './demoPlan.js'

export interface DemoDoStep {
  /** What to do on screen. */
  action: string
  /** Where to find it ("Settings → Policies"). */
  nav: string
  /** A tip for the presenter. */
  tip: string
}

export interface DemoStep {
  id: string
  /** Null for a step of a use case kept for All products (v1.585.0). */
  productId: string | null
  /** The use case the step shows (src/shared/demoUseCases.ts); null when it is in none. */
  useCaseId: string | null
  position: number
  title: string
  durationMinutes: number
  optional: boolean
  role: StepRole
  talkTrack: string[]
  doSteps: DemoDoStep[]
  keyPoints: string[]
  why: string
  checkIn: string
  icon: string | null
  iconColor: string | null
  /** Sent by the Playbooks routes only (src/shared/demoApproval.ts). */
  approval?: ContentApproval
  updatedAt: string
}

export const DEMO_STEP_TITLE_MAX = 300
export const DEMO_STEP_MAX_MINUTES = 120
export const DEMO_STEP_LIST_MAX = 30
export const DEMO_STEP_TALK_MAX = 5000
export const DEMO_STEP_KEY_POINT_MAX = 500
export const DEMO_STEP_DO_ACTION_MAX = 500
export const DEMO_STEP_DO_DETAIL_MAX = 1000
export const DEMO_STEP_WHY_MAX = 2000
export const DEMO_STEP_CHECK_IN_MAX = 1000
/** The most steps one product can have. */
export const DEMO_STEPS_PER_PRODUCT_MAX = 100

export function isStepRole(v: unknown): v is StepRole {
  return typeof v === 'string' && (STEP_ROLES as readonly string[]).includes(v)
}

/** Trims each line and drops the blank ones. */
export function cleanLines(list: readonly string[]): string[] {
  return list.map((s) => s.trim()).filter((s) => s !== '')
}

/** Trims each do step and drops any with no action. */
export function cleanDoSteps(list: readonly Partial<DemoDoStep>[]): DemoDoStep[] {
  return list
    .map((d) => ({ action: (d.action ?? '').trim(), nav: (d.nav ?? '').trim(), tip: (d.tip ?? '').trim() }))
    .filter((d) => d.action !== '')
}

export interface DemoStepsSummary {
  count: number
  /** Minutes of every step. */
  totalMinutes: number
  /** Minutes of the steps that are not optional. */
  requiredMinutes: number
  openings: number
  closings: number
}

/** What a product's steps add up to, for the header above the list. */
export function summarizeDemoSteps(steps: readonly Pick<DemoStep, 'durationMinutes' | 'optional' | 'role'>[]): DemoStepsSummary {
  let totalMinutes = 0
  let requiredMinutes = 0
  let openings = 0
  let closings = 0
  for (const s of steps) {
    totalMinutes += s.durationMinutes
    if (!s.optional) requiredMinutes += s.durationMinutes
    if (s.role === 'opening') openings += 1
    if (s.role === 'closing') closings += 1
  }
  return { count: steps.length, totalMinutes, requiredMinutes, openings, closings }
}
