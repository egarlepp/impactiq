import type { ReviewChoiceCategory, ReviewChoiceKind } from './demoReviewChoices.js'

// What came of a demo (the Review tab of the Demos page, v1.495.0; reworked v1.581.0).
// - Disposition is the fact: the demo was Completed, a No-Show or Cancelled. Required to review.
// - Technical Assessment (product-to-requirement fit) and Technical Sentiment (the buyer's
//   reaction) are picked from Playbooks → After The Demo → What Came of It. Both are required
//   when the demo was Completed, and never kept for a No-Show or a Cancelled demo.
// - Next Step is optional, from the same page's Next Steps list.
// Each pick is kept as a snapshot of the item (DemoReviewPick), so its wording and icon still
// read after the item is renamed or deleted. Something written in instead of picked becomes a
// User Created item in that list (approved when a Leader, Team Admin or App Admin wrote it).
// Saving a disposition marks the demo completed; clearing it takes the review back.

export const DEMO_DISPOSITIONS = ['completed', 'no_show', 'cancelled'] as const
export type DemoDisposition = (typeof DEMO_DISPOSITIONS)[number]

export function isDemoDisposition(v: unknown): v is DemoDisposition {
  return typeof v === 'string' && (DEMO_DISPOSITIONS as readonly string[]).includes(v)
}

/** Assessment and Sentiment are asked for, and required, only for a demo that took place. */
export function dispositionNeedsAssessment(d: DemoDisposition | null): boolean {
  return d === 'completed'
}

/** The review kinds a demo keeps one pick of. */
export const DEMO_REVIEW_PICK_KINDS = ['assessment', 'sentiment', 'next_step'] as const satisfies readonly ReviewChoiceKind[]
export type DemoReviewPickKind = (typeof DEMO_REVIEW_PICK_KINDS)[number]

/** A picked After The Demo item, as it was when picked. */
export interface DemoReviewPick {
  /** The item's id; it may since have been deleted. */
  choiceId: string | null
  /** A base item's key (its text is `demos.review_choice.<key>`), when it had no label. */
  key: string | null
  label: string | null
  icon: string | null
  iconColor: string | null
  category: ReviewChoiceCategory | null
}

const KEY = /^[a-z0-9_]{1,60}$/
const ICON = /^[A-Za-z0-9]{1,80}$/
const HEX = /^#[0-9a-fA-F]{6}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null)

/** A stored pick read back, or null when there is none or it has neither a key nor a label. */
export function cleanReviewPick(v: unknown): DemoReviewPick | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const key = typeof o['key'] === 'string' && KEY.test(o['key']) ? o['key'] : null
  const label = str(o['label'], 60)
  if (!key && !label) return null
  return {
    choiceId: typeof o['choiceId'] === 'string' && UUID.test(o['choiceId']) ? o['choiceId'] : null,
    key,
    label,
    icon: typeof o['icon'] === 'string' && ICON.test(o['icon']) ? o['icon'] : null,
    iconColor: typeof o['iconColor'] === 'string' && HEX.test(o['iconColor']) ? o['iconColor'] : null,
    category: (str(o['category'], 40) as ReviewChoiceCategory | null),
  }
}

/** The text to show for a pick: its label, else the base item's locale string. */
export function reviewPickText(
  pick: Pick<DemoReviewPick, 'key' | 'label'>,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (pick.label) return pick.label
  return pick.key ? t(`demos.review_choice.${pick.key}`) : ''
}

/**
 * The review in one line, as the wrap-up puts it in the activity's notes: the disposition, then
 * the Assessment and Sentiment of a Completed demo ("Completed · Strong Fit · Champion Engaged").
 * Empty before the review.
 */
export function demoReviewLine(
  demo: { disposition: DemoDisposition | null; assessment: DemoReviewPick | null; sentiment: DemoReviewPick | null },
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (!demo.disposition) return ''
  const parts = [t(`demos.review.disposition.${demo.disposition}`)]
  if (dispositionNeedsAssessment(demo.disposition)) {
    for (const pick of [demo.assessment, demo.sentiment]) if (pick) parts.push(reviewPickText(pick, t))
  }
  return parts.filter(Boolean).join(' · ')
}

/** Past this many items a list is a dropdown instead of a row of chips. */
export const DEMO_REVIEW_CHIPS_MAX = 5

export const DEMO_OUTCOME_SUMMARY_MAX = 2000
export const DEMO_FOLLOW_UP_TEXT_MAX = 300
export const DEMO_FOLLOW_UPS_MAX = 20

export interface DemoFollowUp {
  id: string
  text: string
  done: boolean
  /** A day (yyyy-MM-dd), or null when no date was set. */
  due: string | null
  /** The Follow-Ups item it was picked from, with its icon (v1.581.0); null for one written in. */
  choiceId: string | null
  icon: string | null
  iconColor: string | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

type FollowUpInput = { id: string; text: string; done: boolean; due: string | null; choiceId?: string | null; icon?: string | null; iconColor?: string | null }

/** Trims follow-ups, drops blank ones and repeats of an id, and keeps at most the limit. */
export function cleanFollowUps(list: readonly FollowUpInput[]): DemoFollowUp[] {
  const seen = new Set<string>()
  const out: DemoFollowUp[] = []
  for (const item of list) {
    const text = item.text.trim().slice(0, DEMO_FOLLOW_UP_TEXT_MAX)
    if (!text || !item.id || seen.has(item.id)) continue
    seen.add(item.id)
    out.push({
      id: item.id,
      text,
      done: item.done,
      due: item.due && DAY.test(item.due) ? item.due : null,
      choiceId: typeof item.choiceId === 'string' && UUID.test(item.choiceId) ? item.choiceId : null,
      icon: typeof item.icon === 'string' && ICON.test(item.icon) ? item.icon : null,
      iconColor: typeof item.iconColor === 'string' && HEX.test(item.iconColor) ? item.iconColor : null,
    })
    if (out.length === DEMO_FOLLOW_UPS_MAX) break
  }
  return out
}

/** How many follow-ups are done, and how many there are. */
export function followUpProgress(list: readonly Pick<DemoFollowUp, 'done'>[]): { done: number; total: number } {
  return { done: list.filter((f) => f.done).length, total: list.length }
}

export type FollowUpGroup = 'overdue' | 'upcoming' | 'done'

/**
 * The Follow-ups card's groups: Overdue (not done, due before today), Upcoming (not done, due
 * today or later or with no date) and Done. Upcoming runs by due day, undated last; `today` is
 * the reader's own day (yyyy-MM-dd).
 */
export function groupFollowUps<T extends Pick<DemoFollowUp, 'done' | 'due'>>(list: readonly T[], today: string): Record<FollowUpGroup, T[]> {
  const out: Record<FollowUpGroup, T[]> = { overdue: [], upcoming: [], done: [] }
  for (const f of list) {
    if (f.done) out.done.push(f)
    else if (f.due && f.due < today) out.overdue.push(f)
    else out.upcoming.push(f)
  }
  const byDue = (a: T, b: T): number => (a.due ?? '9999-99-99').localeCompare(b.due ?? '9999-99-99')
  out.overdue.sort(byDue)
  out.upcoming.sort(byDue)
  return out
}
