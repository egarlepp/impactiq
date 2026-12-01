// A planned demo (the Demos page, docs/demos.md phase 3): who it is for, the
// products it covers, how long the meeting is, who is on the call, the pain it
// is aimed at and what the presenter expects it to lead to. The plan (which
// steps fit the meeting) is built by demoPlan.ts from the products' current
// steps each time the demo is opened; it is never stored.
import type { CutReason, PlanStepInput } from './demoPlan.js'
import type { DemoCompetitorCard, DemoDiscoveryQuestion, DemoObjection, DemoPain, DemoRole } from './demoContent.js'
import type { DemoStep } from './demoSteps.js'

export const DEMO_STATUSES = ['planned', 'in_progress', 'completed', 'abandoned'] as const
export type DemoStatus = (typeof DEMO_STATUSES)[number]

/**
 * What the presenter expects the demo to lead to. Stored as these keys; the
 * wording is in the locale files (demos.outcome.<key>). "other" comes with the
 * presenter's own words.
 */
export const EXPECTED_OUTCOME_KEYS = [
  'evaluation',
  'decision',
  'another_demo',
  'deep_dive',
  'security_review',
  'proposal',
  'executive_briefing',
  'shortlist',
  'expansion',
  'education',
  'other',
] as const
export type ExpectedOutcomeKey = (typeof EXPECTED_OUTCOME_KEYS)[number]

export function isExpectedOutcomeKey(v: unknown): v is ExpectedOutcomeKey {
  return typeof v === 'string' && (EXPECTED_OUTCOME_KEYS as readonly string[]).includes(v)
}

export const DEMO_TITLE_MAX = 200
export const DEMO_NOTES_MAX = 5000
export const DEMO_OUTCOME_OTHER_MAX = 200
/** The most roles one demo can list as being on the call. */
export const DEMO_ROLES_PER_DEMO_MAX = 30
/** The most demos one list request returns. */
export const DEMO_LIST_MAX = 200

export interface DemoProductRef {
  id: string
  name: string
  icon: string | null
  iconColor: string | null
}

export interface DemoSummary {
  id: string
  title: string
  status: DemoStatus
  ownerId: string
  ownerName: string
  /** True when the caller planned this demo; only the owner can change or delete it. */
  isOwner: boolean
  teamId: string
  scheduledStart: string | null
  meetingMinutes: number | null
  /** The products the demo covers, in the order chosen. A product deleted since is gone from the list. */
  products: DemoProductRef[]
  painId: string | null
  painLabel: string | null
  roles: string[]
  expectedOutcomes: ExpectedOutcomeKey[]
  expectedOutcomeOther: string
  notes: string
  createdAt: string
  updatedAt: string
}

/** A product that can be picked when planning, with what the plan builder needs of its steps. */
export interface DemoProductOption extends DemoProductRef {
  tagline: string
  family: string | null
  moduleLabel: string | null
  steps: PlanStepInput[]
}

/** Everything the Plan a Demo form offers for one team. */
export interface DemoPlanningOptions {
  products: DemoProductOption[]
  roles: DemoRole[]
  pains: DemoPain[]
}

/** One demo with its plan and the content a presenter prepares from (the run sheet). */
export interface DemoDetail extends DemoSummary {
  plan: {
    steps: DemoStep[]
    cut: { step: DemoStep; reason: CutReason }[]
    meetingMinutes: number | null
    reserveMinutes: number
    budgetMinutes: number | null
    plannedMinutes: number
  }
  discovery: DemoDiscoveryQuestion[]
  objections: DemoObjection[]
  competitors: DemoCompetitorCard[]
  /** Each product's closing question, for products that have one. */
  closingQuestions: { productId: string; productName: string; question: string }[]
}

/** Trims role labels and drops blanks and repeats (case-insensitive), keeping the first spelling. */
export function cleanDemoRoles(list: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const s = raw.trim()
    const key = s.toLowerCase()
    if (!s || seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}

/** The outcome keys in list order, each once, unknown ones dropped. */
export function cleanExpectedOutcomes(list: readonly unknown[]): ExpectedOutcomeKey[] {
  return EXPECTED_OUTCOME_KEYS.filter((k) => list.includes(k))
}

/**
 * What the button on a demo says, from its meeting time (decided 2026-11-30):
 * "plan" until an hour before the start, "start" from then until the meeting
 * ends, "review" after. A demo with no meeting time is always "plan".
 */
export type DemoPhase = 'plan' | 'start' | 'review'
export const DEMO_START_WINDOW_MINUTES = 60

export function demoPhase(scheduledStart: string | Date | null, meetingMinutes: number | null, now: Date = new Date()): DemoPhase {
  if (!scheduledStart) return 'plan'
  const start = scheduledStart instanceof Date ? scheduledStart.getTime() : Date.parse(scheduledStart)
  if (Number.isNaN(start)) return 'plan'
  const end = start + (meetingMinutes ?? 60) * 60_000
  if (now.getTime() >= end) return 'review'
  return now.getTime() >= start - DEMO_START_WINDOW_MINUTES * 60_000 ? 'start' : 'plan'
}
