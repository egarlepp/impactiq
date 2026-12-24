import { flagWords } from './demoPlanPage.js'

// Skill gaps (v1.621.0): what the AI Assessments already scored, read across
// calls and coached demos instead of one at a time. No AI call anywhere in
// this file: it averages stored levels, counts how often a criterion came up,
// and finds Playbooks content by matching words.
//
// - Team Skill Gaps (Dashboard, AI Assessment Scores): the team's weakest
//   criteria. Team level only, never a person.
// - Across Your Demos (a demo's Coaching tab): what keeps coming up for one
//   presenter. They read the themes and tips; only their leaders read levels.

/** Role Management keys (src/client/lib/roleAreas.ts lists them). */
export const SKILL_GAPS_PAGE_KEY = 'assessments.skill_gaps'
export const COACHING_PATTERNS_PAGE_KEY = 'demos.coaching_patterns'

/** A criterion is a gap when its average level is under this (levels run 1 to 5). */
export const SKILL_GAP_BELOW_LEVEL = 3
/** A criterion needs this many observed scores, from this many people, before it is judged at all. */
export const SKILL_GAP_MIN_SCORED = 8
export const SKILL_GAP_MIN_PEOPLE = 3
export const SKILL_GAPS_MAX = 5
/** The best criterion is named only when it is truly good. */
const STRONGEST_FROM_LEVEL = 3.5
const TOP_LEVEL = 5

export interface SkillCriterion {
  /** The criterion's id, or its name when it was deleted from the assessment. */
  key: string
  name: string
  weight: number
  /** null = the call showed no evidence either way. */
  level: number | null
}

/** One AI Assessment scored on one call or one coached demo. */
export interface SkillScore {
  source: 'call' | 'demo'
  /** The activity's or demo's id. */
  sourceId: string
  at: number
  ownerId: string
  assessmentName: string
  criteria: SkillCriterion[]
}

const round1 = (n: number): number => Math.round(n * 10) / 10
const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / list.length

// ---- Playbooks content that fits a criterion --------------------------------

export const SKILL_CONTENT_KINDS = ['open_question', 'discovery', 'value', 'story', 'objection'] as const
export type SkillContentKind = typeof SKILL_CONTENT_KINDS[number]

/** The Playbooks page each kind is written on (a section of src/client/lib/playbookSections.ts). */
export const SKILL_CONTENT_SECTION = {
  open_question: 'demo_open_questions',
  discovery: 'demo_discovery',
  value: 'demo_value_statements',
  story: 'demo_stories',
  objection: 'demo_objections',
} as const satisfies Record<SkillContentKind, string>

export interface SkillContentItem {
  kind: SkillContentKind
  text: string
}

export type SkillContentCounts = Record<SkillContentKind, number>

const EMPTY_COUNTS: SkillContentCounts = { open_question: 0, discovery: 0, value: 0, story: 0, objection: 0 }

// Words a rubric uses about any skill, so sharing one says nothing.
const GENERIC_WORDS = new Set(['customer', 'customers', 'clear', 'clearly', 'agreed', 'handled', 'covered', 'stated', 'question', 'questions', 'product', 'products'])

function skillWords(text: string): string[] {
  return [...flagWords(text)].filter((w) => !GENERIC_WORDS.has(w))
}

/** The same word, allowing a short ending ("outcome" and "outcomes"). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return long.length - short.length <= 2 && long.startsWith(short)
}

/**
 * How many approved Playbooks items of each kind speak to a criterion: one
 * shared word with its name, or two with what it looks for (one when the name
 * has no telling word). Plain word matching, so it can miss a good fit.
 */
export function matchSkillContent(criterion: { name: string; lookFor: string }, items: readonly SkillContentItem[]): SkillContentCounts {
  const nameWords = skillWords(criterion.name)
  const lookWords = skillWords(criterion.lookFor).filter((w) => !nameWords.some((n) => sameWord(n, w)))
  const lookNeeded = nameWords.length === 0 ? 1 : 2
  const counts = { ...EMPTY_COUNTS }
  for (const item of items) {
    const words = [...flagWords(item.text)]
    const has = (w: string): boolean => words.some((x) => sameWord(x, w))
    if (nameWords.some(has) || lookWords.filter(has).length >= lookNeeded) counts[item.kind] += 1
  }
  return counts
}

export function totalSkillContent(counts: SkillContentCounts): number {
  return SKILL_CONTENT_KINDS.reduce((n, k) => n + counts[k], 0)
}

// ---- Team Skill Gaps --------------------------------------------------------

export interface SkillAverage {
  key: string
  name: string
  assessmentName: string
  weight: number
  /** Average of the observed levels, one decimal. */
  avgLevel: number
  calls: number
  demos: number
}

export interface SkillGap extends SkillAverage {
  /** Against the same length of time before; null when that had too little to compare. */
  change: number | null
}

export interface TeamSkillGapsSummary {
  calls: number
  demos: number
  people: number
  /** At least one criterion has enough scores to be judged. */
  enough: boolean
  gaps: SkillGap[]
  strongest: SkillAverage | null
}

/** What the dashboard card is sent: the summary, with the Playbooks content per gap. */
export interface TeamSkillGaps extends TeamSkillGapsSummary {
  /** Per gap key; null while Demos is off, since its content is hidden then. */
  content: Record<string, SkillContentCounts> | null
  /** Whether the reader can open Playbooks. */
  canOpenPlaybooks: boolean
}

/**
 * Every criterion with enough observed scores from enough people. The people
 * floor is what keeps the card about the team: with fewer, an average is
 * someone's own score under another name.
 */
export function judgedSkills(scores: readonly SkillScore[]): SkillAverage[] {
  const byKey = new Map<string, { name: string; assessmentName: string; weight: number; levels: number[]; people: Set<string>; calls: number; demos: number }>()
  // Newest first, so a renamed criterion shows its latest name and weight.
  for (const s of [...scores].sort((a, b) => b.at - a.at)) {
    for (const c of s.criteria) {
      if (c.level === null) continue
      let entry = byKey.get(c.key)
      if (!entry) {
        entry = { name: c.name, assessmentName: s.assessmentName, weight: c.weight, levels: [], people: new Set(), calls: 0, demos: 0 }
        byKey.set(c.key, entry)
      }
      entry.levels.push(c.level)
      entry.people.add(s.ownerId)
      if (s.source === 'call') entry.calls += 1
      else entry.demos += 1
    }
  }
  return [...byKey.entries()]
    .filter(([, e]) => e.levels.length >= SKILL_GAP_MIN_SCORED && e.people.size >= SKILL_GAP_MIN_PEOPLE)
    .map(([key, e]) => ({ key, name: e.name, assessmentName: e.assessmentName, weight: e.weight, avgLevel: round1(mean(e.levels)), calls: e.calls, demos: e.demos }))
}

/** The weakest criteria, the largest shortfall times weight first, against the window before. */
export function summarizeSkillGaps(current: readonly SkillScore[], previous: readonly SkillScore[]): TeamSkillGapsSummary {
  const judged = judgedSkills(current)
  const before = new Map(judgedSkills(previous).map((s) => [s.key, s.avgLevel]))
  const pull = (s: SkillAverage): number => (TOP_LEVEL - s.avgLevel) * s.weight
  const best = [...judged].sort((a, b) => b.avgLevel - a.avgLevel || b.weight - a.weight)[0]
  const sources = (kind: SkillScore['source']): number => new Set(current.filter((s) => s.source === kind).map((s) => s.sourceId)).size
  return {
    calls: sources('call'),
    demos: sources('demo'),
    people: new Set(current.map((s) => s.ownerId)).size,
    enough: judged.length > 0,
    gaps: judged
      .filter((s) => s.avgLevel < SKILL_GAP_BELOW_LEVEL)
      .sort((a, b) => pull(b) - pull(a) || a.name.localeCompare(b.name))
      .slice(0, SKILL_GAPS_MAX)
      .map((s) => {
        const was = before.get(s.key)
        return { ...s, change: was === undefined ? null : round1(s.avgLevel - was) }
      }),
    strongest: best && best.avgLevel >= STRONGEST_FROM_LEVEL ? best : null,
  }
}

// ---- Across Your Demos ------------------------------------------------------

/** Patterns are read over the presenter's newest coached demos, and only from the third on. */
export const COACHING_PATTERN_DEMOS = 6
export const COACHING_PATTERN_MIN_DEMOS = 3
export const COACHING_PATTERN_MAX = 4
/** An observed level this low, or no evidence at all, counts as "came up". */
const COACHING_HIT_LEVEL = 2
/** "Getting better" needs this many clear demos in a row at the end. */
const COACHING_CLEAR_RUN = 3

/** One coached demo of the presenter, as stored. */
export interface CoachedDemo {
  criteria: (SkillCriterion & { coaching: string | null })[]
}

export interface CoachingTheme {
  key: string
  name: string
  /** How many of the demos it came up in, out of the demos that looked at it. */
  hits: number
  of: number
  /** Oldest to newest: whether it came up in that demo. */
  cameUp: boolean[]
  tip: string | null
  // Leaders only.
  levels?: (number | null)[]
  avgLevel?: number | null
}

export interface CoachingPatterns {
  /** false: nothing is drawn (a teammate, or a role without the grant). */
  visible: boolean
  /** Reads the levels: a leader of the demo's team, never the presenter. */
  seesLevels: boolean
  /** How many of the presenter's demos have coaching, up to COACHING_PATTERN_DEMOS. */
  coached: number
  themes: CoachingTheme[]
  improving: { name: string; before: number; since: number }[]
  /** Per theme key; null while the content can't be shown. */
  content: Record<string, SkillContentCounts> | null
  canOpenPlaybooks: boolean
}

export const HIDDEN_COACHING_PATTERNS: CoachingPatterns = {
  visible: false, seesLevels: false, coached: 0, themes: [], improving: [], content: null, canOpenPlaybooks: false,
}

/**
 * What keeps coming up over one presenter's coached demos (oldest first): a
 * criterion that was low or never seen in at least two of them and at least
 * half. Levels go in only for a leader; the presenter gets how often it came
 * up and the tip, the same split as the rest of the Coaching tab.
 */
export function findCoachingPatterns(demos: readonly CoachedDemo[], seesLevels: boolean): Pick<CoachingPatterns, 'coached' | 'themes' | 'improving'> {
  if (demos.length < COACHING_PATTERN_MIN_DEMOS) return { coached: demos.length, themes: [], improving: [] }
  const seen = new Map<string, { name: string; weight: number; levels: (number | null)[]; tips: (string | null)[] }>()
  for (const demo of demos) {
    for (const c of demo.criteria) {
      let entry = seen.get(c.key)
      if (!entry) {
        entry = { name: c.name, weight: c.weight, levels: [], tips: [] }
        seen.set(c.key, entry)
      }
      entry.name = c.name
      entry.weight = c.weight
      entry.levels.push(c.level)
      entry.tips.push(c.coaching)
    }
  }
  const themes: (CoachingTheme & { weight: number })[] = []
  const improving: CoachingPatterns['improving'] = []
  for (const [key, e] of seen) {
    const of = e.levels.length
    if (of < COACHING_PATTERN_MIN_DEMOS) continue
    const cameUp = e.levels.map((l) => l === null || l <= COACHING_HIT_LEVEL)
    const hits = cameUp.filter(Boolean).length
    if (hits === 0) continue
    // Clear in every one of the newest demos: say so, and don't call it a theme.
    const since = of - 1 - cameUp.lastIndexOf(true)
    if (since >= COACHING_CLEAR_RUN) { improving.push({ name: e.name, before: hits, since }); continue }
    if (hits < 2 || hits * 2 < of) continue
    const observed = e.levels.filter((l): l is number => l !== null)
    themes.push({
      key, name: e.name, hits, of, cameUp, weight: e.weight,
      tip: e.tips[cameUp.lastIndexOf(true)] ?? null,
      ...(seesLevels ? { levels: e.levels, avgLevel: observed.length === 0 ? null : round1(mean(observed)) } : {}),
    })
  }
  themes.sort((a, b) => b.hits / b.of - a.hits / a.of || b.weight - a.weight || a.name.localeCompare(b.name))
  return {
    coached: demos.length,
    themes: themes.slice(0, COACHING_PATTERN_MAX).map(({ weight: _weight, ...theme }) => theme),
    improving,
  }
}
