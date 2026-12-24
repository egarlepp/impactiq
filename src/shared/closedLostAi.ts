// The AI review of a lost deal on Closed Lost: Needs Review (v1.618.0): what
// the team's own activities, shared notes and demo reviews say about it. Every
// point links to where it was written; where nothing says why the deal was
// lost, the review says that instead of guessing.

/** stated: why it was lost, as written down. concerns: gaps and objections raised. open: asked for or promised, never recorded as done. */
export const LOST_REVIEW_SECTIONS = ['stated', 'concerns', 'open'] as const
export type LostReviewSection = (typeof LOST_REVIEW_SECTIONS)[number]
export const LOST_REVIEW_POINTS_MAX = 5

export interface LostReviewPoint {
  text: string
  /** Keys of the sources it came from. */
  sources: string[]
}
export type LostReviewPoints = Record<LostReviewSection, LostReviewPoint[]>

export interface LostReviewSource {
  key: string
  kind: 'activity' | 'note' | 'ai_note' | 'demo'
  title: string
  /** When the activity or demo took place. */
  date: string
  activityId: string | null
  demoId: string | null
}

export interface ClosedLostAiView {
  canWrite: boolean
  blockedReason: 'demo_account' | 'demo_data' | 'over_budget' | 'team_over_budget' | null
  /** How many written items there are to read; 0 means there is nothing to review. */
  readable: number
  review: (LostReviewPoints & { writtenAt: string; outdated: boolean }) | null
  /** The sources the shown points name. */
  sources: LostReviewSource[]
}

export interface ClosedLostAiStatus {
  visible: boolean
  /** The deals with a saved review. */
  written: string[]
}
