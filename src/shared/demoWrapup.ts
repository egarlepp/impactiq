// The wrap-up of a demo into its activity (docs/demos.md, phase 4, v1.507.0).
import { isDemoOutcomeKey, type DemoOutcomeKey } from './demoReview.js'
import type { DemoAssessmentBlockedReason } from './demoAssessment.js'

// After the run or the review, the demo's owner adds a short summary to the
// linked activity's notes and can set the activity's hours from the time
// presented. Nothing is written until they click, and they pick what goes in:
// activity notes are read by teammates and go to the CRM with the activity,
// so the presenter's own step notes are left out unless they tick them.

export const DEMO_WRAPUP_PARTS = ['outcome', 'summary', 'nextStep', 'followUps', 'run', 'competitors', 'stepNotes'] as const
export type DemoWrapupPart = (typeof DEMO_WRAPUP_PARTS)[number]

/** What is ticked when the card opens: everything but the presenter's step notes. */
export const DEMO_WRAPUP_DEFAULT_PARTS: readonly DemoWrapupPart[] = ['outcome', 'summary', 'nextStep', 'followUps', 'run', 'competitors']

/** The longest wrap-up text one demo adds to an activity. */
export const DEMO_WRAPUP_TEXT_MAX = 3000
/** An activity's notes hold this much (CreateActivitySchema). */
export const ACTIVITY_NOTES_MAX = 5000
/** An activity's hours are capped here (CreateActivitySchema). */
export const ACTIVITY_EFFORT_HOURS_MAX = 24

export interface DemoWrapupLine {
  label: string
  value: string
}

export interface DemoWrapupContent {
  /** The first line, e.g. "Demo wrap-up: Acme Vault for Foxtrot". */
  heading: string
  /** One "Label: value" line each; a line with a blank value is left out. */
  lines: DemoWrapupLine[]
  /** Free lines put in as they are (the time presented and the steps); a blank one is left out. */
  blocks?: string[]
  /** Lists under their own label, one "- item" per entry; an empty list is left out. */
  lists: { label: string; items: string[] }[]
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The wrap-up as plain text, cut to what one demo may add. */
export function buildWrapupText(content: DemoWrapupContent): string {
  const out: string[] = [oneLine(content.heading)]
  for (const l of content.lines) {
    const value = l.value.trim()
    if (value) out.push(`${oneLine(l.label)}: ${value}`)
  }
  for (const block of content.blocks ?? []) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    out.push(...lines)
  }
  for (const list of content.lists) {
    const items = list.items.map(oneLine).filter(Boolean)
    if (items.length === 0) continue
    out.push(`${oneLine(list.label)}:`)
    for (const item of items) out.push(`- ${item}`)
  }
  const text = out.join('\n')
  return text.length > DEMO_WRAPUP_TEXT_MAX ? `${text.slice(0, DEMO_WRAPUP_TEXT_MAX - 1).trimEnd()}…` : text
}

/**
 * The activity's notes with the wrap-up in them. The text added last time is
 * replaced where it still stands, so adding the wrap-up again never repeats
 * it; if the owner edited it away since, the new text goes to the end. Null
 * when the result would not fit in an activity's notes.
 */
export function applyWrapupToNotes(notes: string, previous: string, text: string): string | null {
  const next = text.trim()
  const at = previous ? notes.indexOf(previous) : -1
  const merged = at >= 0
    ? `${notes.slice(0, at)}${next}${notes.slice(at + previous.length)}`
    : notes.trim() ? `${notes.trimEnd()}\n\n${next}` : next
  return merged.length > ACTIVITY_NOTES_MAX ? null : merged
}

/** Time presented as activity hours: to the quarter hour, never under one quarter, never over a day. */
export function wrapupEffortHours(presentedSeconds: number): number {
  const quarters = Math.round(Math.max(0, presentedSeconds) / 900)
  return Math.min(ACTIVITY_EFFORT_HOURS_MAX, Math.max(1, quarters) / 4)
}

/** Whether a demo is far enough along to be wrapped up: its run ended or it has its outcome. */
export function demoCanWrapUp(demo: { runEndedAt: string | Date | null; outcome: string | null }): boolean {
  return !!demo.runEndedAt || !!demo.outcome
}

/** What `POST /api/demos/:id/wrapup` answers. */
export interface DemoWrapupResult {
  wrappedUpAt: string
  /** The activity's hours after the wrap-up. */
  effortHours: number
  /** The activity was sent back to the CRM write-back queue. */
  resynced: boolean
}

// Filling the fields from a call transcript. The owner ticks fields, picks a
// transcript (the calls linked to the activity, a file or pasted text) and
// clicks once: one AI call fills the ticked fields as a draft they then edit.
// The time presented and the step notes come from the run, never from the AI.

export const DEMO_WRAPUP_FILL_PARTS = ['outcome', 'summary', 'nextStep', 'followUps', 'competitors'] as const
export type DemoWrapupFillPart = (typeof DEMO_WRAPUP_FILL_PARTS)[number]

export function isWrapupFillPart(v: unknown): v is DemoWrapupFillPart {
  return typeof v === 'string' && (DEMO_WRAPUP_FILL_PARTS as readonly string[]).includes(v)
}

export interface DemoWrapupFill {
  outcome: DemoOutcomeKey | null
  summary: string
  nextStep: string
  followUps: string[]
  competitors: string[]
}

export const DEMO_WRAPUP_FILL_SUMMARY_MAX = 1200
export const DEMO_WRAPUP_FILL_LINE_MAX = 300
export const DEMO_WRAPUP_FILL_ITEMS_MAX = 8

/** What `GET /api/demos/:id/wrapup` answers: whether the owner can fill from a transcript right now. */
export interface DemoWrapupView {
  canFill: boolean
  blockedReason: DemoAssessmentBlockedReason | null
  /** Linked call recordings with a transcript the owner can pull from. */
  callCount: number
}

/** What `POST /api/demos/:id/wrapup/fill` answers: only the fields asked for. */
export interface DemoWrapupFillResult {
  fields: Partial<DemoWrapupFill>
  /** The transcript was longer than one read takes and was cut. */
  truncated: boolean
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const items = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => text(x, DEMO_WRAPUP_FILL_LINE_MAX)).filter(Boolean).slice(0, DEMO_WRAPUP_FILL_ITEMS_MAX) : [])

/** The AI's answer as fields, bounded, and only the parts that were asked for. Null when it is not usable JSON. */
export function parseWrapupFill(answer: string, parts: readonly DemoWrapupFillPart[]): Partial<DemoWrapupFill> | null {
  const start = answer.indexOf('{')
  const end = answer.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let raw: unknown
  try { raw = JSON.parse(answer.slice(start, end + 1)) } catch { return null }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const src = raw as Record<string, unknown>
  const out: Partial<DemoWrapupFill> = {}
  if (parts.includes('outcome')) out.outcome = isDemoOutcomeKey(src['outcome']) ? src['outcome'] : null
  if (parts.includes('summary')) out.summary = text(src['summary'], DEMO_WRAPUP_FILL_SUMMARY_MAX)
  if (parts.includes('nextStep')) out.nextStep = text(src['nextStep'], DEMO_WRAPUP_FILL_LINE_MAX)
  if (parts.includes('followUps')) out.followUps = items(src['followUps'])
  if (parts.includes('competitors')) out.competitors = items(src['competitors'])
  return out
}
