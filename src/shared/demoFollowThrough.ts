// Demo Follow-Through dashboard (v1.597.0): what is still open after the
// team's demos. Three kinds of item: a follow-up not ticked off, a demo that
// is over with no review, and a held demo with no call transcript attached.
// The route sends the items; the page works out overdue / due soon against
// the reader's own day, since a follow-up's due date is a day, not a time.

export const FOLLOW_THROUGH_KINDS = ['follow_up', 'needs_review', 'no_transcript'] as const
export type FollowThroughKind = (typeof FOLLOW_THROUGH_KINDS)[number]

/** How far back the dashboard looks for demos (days). */
export const FOLLOW_THROUGH_LOOKBACK_DAYS = 365
/** A follow-up due within this many days counts as due soon. */
export const FOLLOW_THROUGH_SOON_DAYS = 7

export interface FollowThroughItem {
  demoId: string
  demoTitle: string
  /** When the demo was run, or else scheduled (ISO); null when it has neither. */
  demoAt: string | null
  /** The presenter, for the team's leaders and the presenter only; null for anyone else. */
  ownerName: string | null
  isOwner: boolean
  kind: FollowThroughKind
  /** A follow-up's text, icon and due day (yyyy-MM-dd); null on the other kinds. */
  text: string | null
  icon: string | null
  iconColor: string | null
  due: string | null
}

export interface FollowThroughData {
  items: FollowThroughItem[]
  /** Follow-ups on the same demos, ticked off or not, for the progress figure. */
  followUps: { total: number; done: number }
  /** True when a transcript provider or the caller's role lets the route report missing transcripts. */
  transcripts: boolean
}

export type FollowThroughStatus = 'overdue' | 'due_soon' | 'upcoming' | 'no_date' | 'needs_review' | 'no_transcript'

/** Whole days from `fromDay` to `toDay` (both yyyy-MM-dd); negative when `toDay` is earlier. */
export function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000)
}

export function followThroughStatus(item: Pick<FollowThroughItem, 'kind' | 'due'>, today: string): FollowThroughStatus {
  if (item.kind !== 'follow_up') return item.kind
  if (!item.due) return 'no_date'
  const left = daysBetween(today, item.due)
  if (left < 0) return 'overdue'
  return left <= FOLLOW_THROUGH_SOON_DAYS ? 'due_soon' : 'upcoming'
}

export interface FollowThroughTotals {
  overdue: number
  /** Days the oldest overdue follow-up is late; 0 with none. */
  oldestOverdueDays: number
  dueSoon: number
  openFollowUps: number
  needsReview: number
  noTranscript: number
  /** Demos with at least one item. */
  demos: number
}

export function summarizeFollowThrough(items: readonly FollowThroughItem[], today: string): FollowThroughTotals {
  const totals: FollowThroughTotals = { overdue: 0, oldestOverdueDays: 0, dueSoon: 0, openFollowUps: 0, needsReview: 0, noTranscript: 0, demos: new Set(items.map((i) => i.demoId)).size }
  for (const item of items) {
    const status = followThroughStatus(item, today)
    if (item.kind === 'follow_up') totals.openFollowUps += 1
    if (status === 'overdue') {
      totals.overdue += 1
      totals.oldestOverdueDays = Math.max(totals.oldestOverdueDays, daysBetween(item.due!, today))
    } else if (status === 'due_soon') totals.dueSoon += 1
    else if (status === 'needs_review') totals.needsReview += 1
    else if (status === 'no_transcript') totals.noTranscript += 1
  }
  return totals
}

const ORDER: Record<FollowThroughStatus, number> = { overdue: 0, needs_review: 1, due_soon: 2, no_transcript: 3, upcoming: 4, no_date: 5 }

/** The default order: overdue first (oldest first), then reviews, what is due soon, transcripts and the rest. */
export function sortFollowThrough<T extends FollowThroughItem>(items: readonly T[], today: string): T[] {
  return [...items].sort((a, b) => {
    const sa = followThroughStatus(a, today)
    const sb = followThroughStatus(b, today)
    if (sa !== sb) return ORDER[sa] - ORDER[sb]
    const ka = a.due ?? a.demoAt ?? ''
    const kb = b.due ?? b.demoAt ?? ''
    return ka < kb ? -1 : ka > kb ? 1 : 0
  })
}
