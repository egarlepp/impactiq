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
// - Skill Coverage (Playbooks, Products; v1.622.0): the team's weak criteria
//   that have nothing in Playbooks to practice with.
// - 1:1 Prep (AI Assessment Scores, By Person; v1.622.0): one person's newest
//   scored work, for the leaders of their own team only.
// - The skill check on What Changed (v1.622.0): a criterion that slipped last
//   week against its usual level.

/** Role Management keys (src/client/lib/roleAreas.ts lists them). */
export const SKILL_GAPS_PAGE_KEY = 'assessments.skill_gaps'
export const COACHING_PATTERNS_PAGE_KEY = 'demos.coaching_patterns'
export const SKILL_COVERAGE_PAGE_KEY = 'playbooks.skill_coverage'
export const ONE_TO_ONE_PAGE_KEY = 'assessments.one_to_one'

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
  /** The tip written for the presenter; coached demos only. */
  coaching?: string | null
  /** Why the level was given. */
  rationale?: string | null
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
export function judgedSkills(scores: readonly SkillScore[], minScored = SKILL_GAP_MIN_SCORED): SkillAverage[] {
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
    .filter(([, e]) => e.levels.length >= minScored && e.people.size >= SKILL_GAP_MIN_PEOPLE)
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

// ---- Skill Coverage ---------------------------------------------------------

export const SKILL_COVERAGE_WEEKS = 12
const SKILL_COVERAGE_MAX = 12

export interface SkillCoverageRow {
  key: string
  name: string
  assessmentName: string
  avgLevel: number
  counts: SkillContentCounts
}

export interface SkillCoverage {
  /** false: nothing is drawn (no score access, no grant, or Demos is off). */
  visible: boolean
  /** At least one criterion has enough scores to be judged. */
  enough: boolean
  /** Every weak skill, the ones with nothing written first. */
  rows: SkillCoverageRow[]
}

export const HIDDEN_SKILL_COVERAGE: SkillCoverage = { visible: false, enough: false, rows: [] }

/** The criteria under SKILL_GAP_BELOW_LEVEL, weakest first. */
export function weakSkills(scores: readonly SkillScore[]): { enough: boolean; weak: SkillAverage[] } {
  const judged = judgedSkills(scores)
  return {
    enough: judged.length > 0,
    weak: judged.filter((s) => s.avgLevel < SKILL_GAP_BELOW_LEVEL)
      .sort((a, b) => a.avgLevel - b.avgLevel || b.weight - a.weight || a.name.localeCompare(b.name))
      .slice(0, SKILL_COVERAGE_MAX),
  }
}

/** Weak skills with their Playbooks content, the ones with nothing to practice with first. */
export function skillCoverageRows(weak: readonly SkillAverage[], content: Record<string, SkillContentCounts>): SkillCoverageRow[] {
  const rows = weak.map((s) => ({ key: s.key, name: s.name, assessmentName: s.assessmentName, avgLevel: s.avgLevel, counts: content[s.key] ?? { ...EMPTY_COUNTS } }))
  const covered = (r: SkillCoverageRow): number => (totalSkillContent(r.counts) > 0 ? 1 : 0)
  return rows.sort((a, b) => covered(a) - covered(b))
}

// ---- The skill check on What Changed ----------------------------------------

export interface SkillSlip {
  name: string
  level: number
  usual: number
  /** Scored calls and demos last week that showed this criterion. */
  scored: number
}

/**
 * The criterion that fell the most last week against its usual level, or null.
 * Team level: last week needs scores from SKILL_GAP_MIN_PEOPLE people as well
 * as `minScored` of them, and the usual level needs what judgedSkills() asks.
 */
export function findSkillSlip(week: readonly SkillScore[], before: readonly SkillScore[], opts: { minScored: number; minDrop: number }): SkillSlip | null {
  const usual = new Map(judgedSkills(before).map((s) => [s.key, s]))
  const now = judgedSkills(week, opts.minScored)
  const slips = now.flatMap((s) => {
    const was = usual.get(s.key)
    const drop = was ? round1(was.avgLevel - s.avgLevel) : 0
    return was && drop >= opts.minDrop ? [{ drop, weight: s.weight, slip: { name: s.name, level: s.avgLevel, usual: was.avgLevel, scored: s.calls + s.demos } }] : []
  })
  slips.sort((a, b) => b.drop - a.drop || b.weight - a.weight || a.slip.name.localeCompare(b.slip.name))
  return slips[0]?.slip ?? null
}

// ---- Across Your Demos ------------------------------------------------------

/** Patterns are read over the presenter's newest coached demos, and only from the third on. */
export const COACHING_PATTERN_DEMOS = 6
export const COACHING_PATTERN_MIN_DEMOS = 3
export const COACHING_PATTERN_MAX = 4
/** An observed level this low, or no evidence at all, counts as "came up". */
export const SKILL_LOW_LEVEL = 2
/** "Getting better" needs this many clear demos in a row at the end. */
const COACHING_CLEAR_RUN = 3

/** One coached demo of the presenter, as stored. */
export interface CoachedDemo {
  criteria: SkillCriterion[]
}

/** One criterion over several scored pieces of work, oldest first. */
interface CriterionRun {
  key: string
  name: string
  weight: number
  levels: (number | null)[]
  /** Whether it came up each time: a low level, or no evidence at all. */
  cameUp: boolean[]
  hits: number
  /** How many in a row at the end it did not come up in. */
  since: number
  /** The same positions as `levels`. */
  seen: SkillCriterion[]
}

/** Every criterion of the work given (oldest first), over its newest `last` times. */
function criterionRuns(work: readonly { criteria: readonly SkillCriterion[] }[], last = Infinity): CriterionRun[] {
  const byKey = new Map<string, SkillCriterion[]>()
  for (const w of work) {
    for (const c of w.criteria) {
      const list = byKey.get(c.key)
      if (list) list.push(c)
      else byKey.set(c.key, [c])
    }
  }
  return [...byKey].map(([key, all]) => {
    const seen = all.slice(-last)
    const levels = seen.map((c) => c.level)
    const cameUp = levels.map((l) => l === null || l <= SKILL_LOW_LEVEL)
    const newest = seen[seen.length - 1]!
    return {
      key, name: newest.name, weight: newest.weight, levels, cameUp, seen,
      hits: cameUp.filter(Boolean).length, since: levels.length - 1 - cameUp.lastIndexOf(true),
    }
  })
}

/** Low or never seen in at least two of them and at least half. */
const keepsComingUp = (r: CriterionRun): boolean => r.hits >= 2 && r.hits * 2 >= r.levels.length
/** It came up before, and not once in the newest ones. */
const gotBetter = (r: CriterionRun): boolean => r.hits > 0 && r.since >= COACHING_CLEAR_RUN
const byHowOften = (a: CriterionRun, b: CriterionRun): number =>
  b.hits / b.levels.length - a.hits / a.levels.length || b.weight - a.weight || a.name.localeCompare(b.name)
const averageOf = (levels: readonly (number | null)[]): number | null => {
  const observed = levels.filter((l): l is number => l !== null)
  return observed.length === 0 ? null : round1(mean(observed))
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
  const runs = criterionRuns(demos).filter((r) => r.levels.length >= COACHING_PATTERN_MIN_DEMOS)
  return {
    coached: demos.length,
    themes: runs.filter((r) => !gotBetter(r) && keepsComingUp(r)).sort(byHowOften).slice(0, COACHING_PATTERN_MAX).map((r) => ({
      key: r.key, name: r.name, hits: r.hits, of: r.levels.length, cameUp: r.cameUp,
      tip: r.seen[r.cameUp.lastIndexOf(true)]?.coaching ?? null,
      ...(seesLevels ? { levels: r.levels, avgLevel: averageOf(r.levels) } : {}),
    })),
    improving: runs.filter(gotBetter).map((r) => ({ name: r.name, before: r.hits, since: r.since })),
  }
}

// ---- 1:1 Prep ---------------------------------------------------------------

/** The newest scored calls and demos read for one person, how far back, and how many are needed. */
export const ONE_TO_ONE_WORK = 12
export const ONE_TO_ONE_WEEKS = 26
export const ONE_TO_ONE_MIN_WORK = 3
/** Per criterion, its newest levels. */
const ONE_TO_ONE_LEVELS = 6
const ONE_TO_ONE_MAX = 3
const PRAISE_FROM_LEVEL = 4

export interface OneToOneSkill {
  key: string
  name: string
  /** Oldest to newest; null = not observed. */
  levels: (number | null)[]
}

export interface OneToOnePrep {
  name: string
  calls: number
  demos: number
  /** false: too few scored to show a pattern. */
  enough: boolean
  praise: (OneToOneSkill & { improving: boolean })[]
  workOn: (OneToOneSkill & {
    /** The newest tip already written for them, else why the newest low level was given. */
    tip: string | null
    why: string | null
  })[]
  /** Their newest coached demo, for a link to its Coaching tab. */
  latestDemoId: string | null
}

/**
 * One person's newest scored work, calls and coached demos together: what to
 * start with (steadily good and seen the last time, or got better), then what to work on, by the
 * same rule as Across Your Demos. Fewer than three scored says nothing.
 */
export function buildOneToOnePrep(scores: readonly SkillScore[]): Omit<OneToOnePrep, 'name'> {
  const newest = [...scores].sort((a, b) => b.at - a.at)
  // One call can carry several assessments: count the work, not the scores.
  const work = [...new Set(newest.map((s) => `${s.source}:${s.sourceId}`))].slice(0, ONE_TO_ONE_WORK)
  const read = newest.filter((s) => work.includes(`${s.source}:${s.sourceId}`)).reverse()
  const count = (source: SkillScore['source']): number => work.filter((w) => w.startsWith(`${source}:`)).length
  const base = { calls: count('call'), demos: count('demo'), latestDemoId: newest.find((s) => s.source === 'demo')?.sourceId ?? null }
  if (work.length < ONE_TO_ONE_MIN_WORK) return { ...base, enough: false, praise: [], workOn: [] }
  const runs = criterionRuns(read, ONE_TO_ONE_LEVELS).filter((r) => r.levels.length >= ONE_TO_ONE_MIN_WORK)
  const good = runs.filter((r) => gotBetter(r) || (!keepsComingUp(r) && r.since > 0 && (averageOf(r.levels) ?? 0) >= PRAISE_FROM_LEVEL))
  return {
    ...base,
    enough: true,
    praise: good
      .sort((a, b) => Number(gotBetter(b)) - Number(gotBetter(a)) || (averageOf(b.levels) ?? 0) - (averageOf(a.levels) ?? 0) || b.weight - a.weight)
      .slice(0, ONE_TO_ONE_MAX)
      .map((r) => ({ key: r.key, name: r.name, levels: r.levels, improving: gotBetter(r) })),
    workOn: runs.filter((r) => !gotBetter(r) && keepsComingUp(r)).sort(byHowOften).slice(0, ONE_TO_ONE_MAX).map((r) => {
      const low = r.seen.filter((_, i) => r.cameUp[i]).reverse()
      return {
        key: r.key, name: r.name, levels: r.levels,
        tip: low.find((c) => c.coaching)?.coaching ?? null,
        why: low.find((c) => c.rationale)?.rationale ?? null,
      }
    }),
  }
}
