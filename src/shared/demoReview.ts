// What came of a demo (the Review tab of the Demos page, v1.495.0): an outcome
// the owner picks after the meeting, a short summary, the next step and the
// follow-ups it left. Saving an outcome marks the demo completed.

export const DEMO_OUTCOME_KEYS = ['landed_well', 'mixed', 'did_not_land', 'no_show', 'rescheduled'] as const
export type DemoOutcomeKey = (typeof DEMO_OUTCOME_KEYS)[number]

export function isDemoOutcomeKey(v: unknown): v is DemoOutcomeKey {
  return typeof v === 'string' && (DEMO_OUTCOME_KEYS as readonly string[]).includes(v)
}

export const DEMO_OUTCOME_SUMMARY_MAX = 2000
export const DEMO_NEXT_STEP_MAX = 300
export const DEMO_FOLLOW_UP_TEXT_MAX = 300
export const DEMO_FOLLOW_UPS_MAX = 20

export interface DemoFollowUp {
  id: string
  text: string
  done: boolean
  /** A day (yyyy-MM-dd), or null when no date was set. */
  due: string | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Trims follow-ups, drops blank ones and repeats of an id, and keeps at most the limit. */
export function cleanFollowUps(list: readonly { id: string; text: string; done: boolean; due: string | null }[]): DemoFollowUp[] {
  const seen = new Set<string>()
  const out: DemoFollowUp[] = []
  for (const item of list) {
    const text = item.text.trim().slice(0, DEMO_FOLLOW_UP_TEXT_MAX)
    if (!text || !item.id || seen.has(item.id)) continue
    seen.add(item.id)
    out.push({ id: item.id, text, done: item.done, due: item.due && DAY.test(item.due) ? item.due : null })
    if (out.length === DEMO_FOLLOW_UPS_MAX) break
  }
  return out
}

/** How many follow-ups are done, and how many there are. */
export function followUpProgress(list: readonly Pick<DemoFollowUp, 'done'>[]): { done: number; total: number } {
  return { done: list.filter((f) => f.done).length, total: list.length }
}
