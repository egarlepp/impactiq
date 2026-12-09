import type { WithApproval } from './demoApproval.js'

// Playbooks → After The Demo (v1.580.0, docs/demos.md): the lists a demo's review picks from.
// - What Came of It: Technical Assessment (the SE's view of product-to-requirement fit),
//   Technical Sentiment (the buyer's reaction) and Next Steps (what happens after the demo).
// - Follow-Ups: the follow-up tasks offered when adding one to a demo.
// One table (demo_review_choices) holds all four, told apart by `kind`. Each item has an icon,
// an icon color, a product scope (every product or chosen ones) and the approval rule pains use
// (approval kind `review_choices`). Assessment and Sentiment items also say what they count as
// (`category`), so the Demos dashboard can chart choices people wrote in.
//
// Every install starts with the base items (BASE_REVIEW_CHOICES, migration 0232). A base item
// has a `key` and no stored label: its text comes from the locale files
// (`demos.review_choice.<key>`), so it reads in the clicker's language and the evaluation
// request follows Terminology. Renaming one stores a label, which then wins. A base item an
// admin deletes stays deleted.

export const REVIEW_CHOICE_KINDS = ['assessment', 'sentiment', 'next_step', 'follow_up'] as const
export type ReviewChoiceKind = (typeof REVIEW_CHOICE_KINDS)[number]

export const ASSESSMENT_CATEGORIES = ['fit', 'partial', 'gap', 'not_fit'] as const
export type AssessmentCategory = (typeof ASSESSMENT_CATEGORIES)[number]
export const SENTIMENT_CATEGORIES = ['positive', 'neutral', 'negative', 'blocked'] as const
export type SentimentCategory = (typeof SENTIMENT_CATEGORIES)[number]
export type ReviewChoiceCategory = AssessmentCategory | SentimentCategory

/** The categories a kind's items pick from; empty for kinds that have none. */
export function categoriesFor(kind: ReviewChoiceKind): readonly ReviewChoiceCategory[] {
  if (kind === 'assessment') return ASSESSMENT_CATEGORIES
  if (kind === 'sentiment') return SENTIMENT_CATEGORIES
  return []
}

export function isReviewChoiceKind(v: unknown): v is ReviewChoiceKind {
  return typeof v === 'string' && (REVIEW_CHOICE_KINDS as readonly string[]).includes(v)
}

/** Whether `category` is a valid choice for an item of this kind (null for kinds without one). */
export function categoryFits(kind: ReviewChoiceKind, category: string | null): boolean {
  const allowed = categoriesFor(kind)
  return allowed.length === 0 ? category === null : category !== null && (allowed as readonly string[]).includes(category)
}

/** Longest label. Suggestions are 1 to 3 words; the page counts words but never refuses more. */
export const REVIEW_CHOICE_LABEL_MAX = 60
export const REVIEW_CHOICE_SUGGESTED_WORDS = 3
/** Most items per kind. */
export const REVIEW_CHOICES_MAX = 100

export function wordCount(label: string): number {
  const trimmed = label.trim()
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length
}

const HEX = /^#[0-9a-fA-F]{6}$/
export function isIconColor(v: unknown): v is string {
  return typeof v === 'string' && HEX.test(v)
}

export interface BaseReviewChoice {
  kind: ReviewChoiceKind
  key: string
  icon: string
  /** Null draws the icon in the theme color. */
  iconColor: string | null
  category: ReviewChoiceCategory | null
}

// Migration 0232 adds these to every install, in this order; demoReviewChoices.test.ts keeps
// the migration, this list and the English text in step. Colors: emerald 600, amber 600,
// orange 600, rose 600, slate 500, violet 600, sky 600; null is the theme color.
export const BASE_REVIEW_CHOICES: readonly BaseReviewChoice[] = [
  { kind: 'assessment', key: 'strong_fit', icon: 'CircleCheckBig', iconColor: '#059669', category: 'fit' },
  { kind: 'assessment', key: 'partial_fit', icon: 'Wrench', iconColor: '#d97706', category: 'partial' },
  { kind: 'assessment', key: 'gap_identified', icon: 'TriangleAlert', iconColor: '#ea580c', category: 'gap' },
  { kind: 'assessment', key: 'not_a_fit', icon: 'CircleX', iconColor: '#e11d48', category: 'not_fit' },
  { kind: 'sentiment', key: 'champion_engaged', icon: 'HeartHandshake', iconColor: '#059669', category: 'positive' },
  { kind: 'sentiment', key: 'neutral_passive', icon: 'Meh', iconColor: '#64748b', category: 'neutral' },
  { kind: 'sentiment', key: 'skeptical', icon: 'MessageCircleQuestion', iconColor: '#d97706', category: 'negative' },
  { kind: 'sentiment', key: 'hostile_blocked', icon: 'Ban', iconColor: '#e11d48', category: 'blocked' },
  { kind: 'next_step', key: 'deep_dive_demo', icon: 'Presentation', iconColor: null, category: null },
  { kind: 'next_step', key: 'eval_requested', icon: 'FlaskConical', iconColor: '#7c3aed', category: null },
  { kind: 'next_step', key: 'stalled', icon: 'CirclePause', iconColor: '#64748b', category: null },
  { kind: 'next_step', key: 'proposal_pricing', icon: 'FileText', iconColor: null, category: null },
  { kind: 'next_step', key: 'security_review', icon: 'Lock', iconColor: '#64748b', category: null },
  { kind: 'next_step', key: 'reschedule', icon: 'CalendarClock', iconColor: '#0284c7', category: null },
  { kind: 'follow_up', key: 'send_recording', icon: 'Send', iconColor: null, category: null },
  { kind: 'follow_up', key: 'send_recap', icon: 'Mail', iconColor: null, category: null },
  { kind: 'follow_up', key: 'share_pricing', icon: 'Receipt', iconColor: null, category: null },
  { kind: 'follow_up', key: 'send_security_docs', icon: 'BookOpen', iconColor: null, category: null },
]

/** One item of an After The Demo list, as the Playbooks routes send it. */
export interface DemoReviewChoice extends WithApproval {
  id: string
  kind: ReviewChoiceKind
  /** A base item's key; null for items people added. */
  key: string | null
  /** Null on a base item that was never renamed: show `demos.review_choice.<key>`. */
  label: string | null
  icon: string | null
  iconColor: string | null
  category: ReviewChoiceCategory | null
  allProducts: boolean
  productIds: string[]
  position: number
  updatedAt: string
}

/** The text to show: the stored label, else the base item's locale string. */
export function reviewChoiceText(
  item: Pick<DemoReviewChoice, 'key' | 'label'>,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (item.label) return item.label
  return item.key ? t(`demos.review_choice.${item.key}`) : ''
}
