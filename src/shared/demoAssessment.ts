import { computeAssessmentScores } from './aiAssessments.js'

// The demo AI assessment (v1.497.0, docs/demos.md). One run reads a demo's
// transcript and writes two things from the AI Assessments assigned to the
// demo's activity type:
// - coaching for the presenter: what they did, what to do better and what
//   they missed, overall and per criterion;
// - a 1-5 level per criterion, from which ImpactIQ computes the scores.
// The presenter never sees levels or scores (nobody grades their own demo).
// Leaders see both and add their own overall score. The transcript is read
// once and never stored.

/** The longest transcript one run reads (it has to fit the 256 KB request limit). */
export const DEMO_TRANSCRIPT_MAX_CHARS = 200_000
/** Shorter than this is not a transcript worth an AI call. */
export const DEMO_TRANSCRIPT_MIN_CHARS = 200
export const DEMO_TRANSCRIPT_NAME_MAX = 200
export const DEMO_COACHING_POINTS_MAX = 8
export const DEMO_COACHING_TEXT_MAX = 600
export const DEMO_COACHING_QUOTE_MAX = 300
export const DEMO_COACHING_SUMMARY_MAX = 2000
export const DEMO_CRITERION_QUOTES_MAX = 3
export const DEMO_LEADER_NOTE_MAX = 2000
export const DEMO_LEADER_SCORES = [1, 2, 3, 4, 5] as const

export const DEMO_ASSESSMENT_SOURCES = ['upload', 'calls'] as const
export type DemoAssessmentSource = typeof DEMO_ASSESSMENT_SOURCES[number]

/** One coaching point, with the words from the call it is based on when there are any. */
export interface DemoCoachingPoint {
  text: string
  quote: string | null
}

export interface DemoAnalysis {
  summary: string
  strengths: DemoCoachingPoint[]
  improvements: DemoCoachingPoint[]
  missed: DemoCoachingPoint[]
}

export const EMPTY_DEMO_ANALYSIS: DemoAnalysis = { summary: '', strengths: [], improvements: [], missed: [] }

/** One criterion as stored: the level is for leaders, the rest is coaching. */
export interface DemoCriterionResult {
  criterionId: string | null
  name: string
  weight: number
  // null = the call showed no evidence either way.
  level: number | null
  rationale: string | null
  coaching: string | null
  quotes: string[]
}

/** One AI Assessment as scored on a demo, with a snapshot of its criteria. */
export interface DemoRubricResult {
  assessmentId: string | null
  name: string
  version: number
  zeroed: number
  observed: number | null
  notObservedCount: number
  criteriaCount: number
  criteria: DemoCriterionResult[]
}

// ---- What a reader is sent --------------------------------------------------

export interface DemoCriterionView {
  name: string
  /** Whether the call showed anything for this criterion. */
  observed: boolean
  rationale: string | null
  coaching: string | null
  quotes: string[]
  // Leaders only.
  level?: number | null
  weight?: number
}

export interface DemoRubricView {
  name: string
  version: number
  criteria: DemoCriterionView[]
  // Leaders only.
  scores?: { zeroed: number; observed: number | null; notObservedCount: number; criteriaCount: number }
}

/** What a reader gets of the stored rubric results: levels and scores only for leaders. */
export function presentDemoRubrics(rubrics: readonly DemoRubricResult[], seesScores: boolean): DemoRubricView[] {
  return rubrics.map((r) => ({
    name: r.name,
    version: r.version,
    criteria: r.criteria.map((c) => ({
      name: c.name,
      observed: c.level !== null,
      rationale: c.rationale,
      coaching: c.coaching,
      quotes: c.quotes,
      ...(seesScores ? { level: c.level, weight: c.weight } : {}),
    })),
    ...(seesScores ? { scores: { zeroed: r.zeroed, observed: r.observed, notObservedCount: r.notObservedCount, criteriaCount: r.criteriaCount } } : {}),
  }))
}

/** Both scores of one rubric, from its criteria's levels. */
export function scoreDemoRubric(criteria: readonly Pick<DemoCriterionResult, 'weight' | 'level'>[]): Pick<DemoRubricResult, 'zeroed' | 'observed' | 'notObservedCount' | 'criteriaCount'> {
  const s = computeAssessmentScores(criteria)
  return { zeroed: s.zeroed, observed: s.observed, notObservedCount: s.notObservedCount, criteriaCount: s.criteriaCount }
}

export const DEMO_ASSESSMENT_BLOCKED_REASONS = [
  'not_owner',
  'demo_data',
  'team_off',
  'unavailable',
  'over_budget',
  'team_over_budget',
] as const
export type DemoAssessmentBlockedReason = typeof DEMO_ASSESSMENT_BLOCKED_REASONS[number]

export interface DemoLeaderScore {
  score: number | null
  note: string
  byName: string | null
  at: string | null
}

/** The Coaching tab of a demo. */
export interface DemoAssessmentView {
  /** false for a teammate: only the presenter and their leaders read it. */
  visible: boolean
  isOwner: boolean
  /** Leaders of the demo's team (never the presenter): levels, scores and the overall score. */
  seesScores: boolean
  canRun: boolean
  blockedReason: DemoAssessmentBlockedReason | null
  /** The AI Assessments that run on this demo now. */
  assigned: { assessmentId: string; name: string }[]
  /** The presenter has a call transcript attached to the demo (src/shared/demoTranscript.ts). */
  hasTranscript: boolean
  result: {
    runAt: string
    runByName: string | null
    source: DemoAssessmentSource
    sourceName: string | null
    /** The transcript was too long to read whole. */
    truncated: boolean
    analysis: DemoAnalysis
    rubrics: DemoRubricView[]
  } | null
  /** Only sent to leaders. */
  leader: DemoLeaderScore | null
}

export const HIDDEN_DEMO_ASSESSMENT: DemoAssessmentView = {
  visible: false, isOwner: false, seesScores: false, canRun: false, blockedReason: null, assigned: [], hasTranscript: false, result: null, leader: null,
}

/**
 * A caption line without its markup: everything between "<" and ">" goes,
 * except that a voice tag keeps its speaker (<v Dana Lee>Hello</v> reads
 * "Dana Lee: Hello"). Read character by character, so no "<" or ">" is left.
 */
function stripCaptionTags(line: string): string {
  let out = ''
  let tag: string | null = null
  for (const ch of line) {
    if (tag === null) {
      if (ch === '<') tag = ''
      else if (ch !== '>') out += ch
    } else if (ch === '>') {
      const voice = /^v\s+(.+)$/i.exec(tag.trim())
      if (voice) out += `${voice[1]!.trim()}: `
      tag = null
    } else if (ch !== '<') {
      tag += ch
    }
  }
  return out.trim()
}

/**
 * A pasted or uploaded transcript as plain text: caption files (.vtt, .srt)
 * lose their cue numbers and timing lines, blank runs collapse. The words and
 * speaker names stay as they are.
 */
export function cleanTranscriptText(raw: string): string {
  const out: string[] = []
  let blank = false
  for (const original of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const line = original.trim()
    if (line === 'WEBVTT' || /^\d+$/.test(line) || /^(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/.test(line)) continue
    if (line === '') {
      if (!blank && out.length > 0) out.push('')
      blank = true
      continue
    }
    blank = false
    out.push(stripCaptionTags(line))
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  return out.join('\n')
}
