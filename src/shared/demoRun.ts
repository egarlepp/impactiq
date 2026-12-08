// Running a demo (docs/demos.md, phase 4, v1.503.0): the presenter starts the
// run, walks the plan's steps and ends it. The run keeps a clock (paused time
// does not count), the seconds spent on each step, the steps skipped, a note
// per step and the competitors that came up. The plan itself is still never
// stored: the run only points at steps by id, and a step deleted since is
// simply no longer listed.
import type { DemoRescueAnswer } from './demoContent.js'
import type { DemoUseCaseScript } from './demoUseCases.js'

/** Where the presenter is in the run. Everything is keyed by demo step id or competitor card id. */
export interface DemoRunState {
  currentStepId: string | null
  /** Seconds spent on each step so far. */
  stepSeconds: Record<string, number>
  skippedStepIds: string[]
  /** The presenter's note on a step. Sent only to the presenter. */
  stepNotes: Record<string, string>
  /** Competitor cards the presenter marked as mentioned on the call. */
  competitorIds: string[]
}

export interface DemoRun {
  startedAt: string
  /** Null while the demo is being presented. */
  endedAt: string | null
  /** Set while the run is paused. */
  pausedAt: string | null
  /** Paused time before the pause now open, if any. */
  pausedSeconds: number
  pauseCount: number
  /** True when the run was ended by the app, not by the presenter (v1.558.0). */
  autoEnded: boolean
  /** Which limit ended it (v1.565.0): paused too long, or still live too long after the meeting's scheduled end. */
  autoEndReason: DemoAutoEndReason | null
  /** Seconds counted as presented after an automatic end: at most the meeting's length (v1.565.0). Null otherwise. */
  presentedSeconds: number | null
  /** The meeting's length in minutes (60 when none was set), the most an automatic end counts as presented. */
  meetingMinutes: number
  state: DemoRunState
}

/** A Rescue Me answer as the presenter view gets it, for the demo's products only. */
export type DemoRunRescue = Pick<DemoRescueAnswer, 'id' | 'question' | 'answer' | 'keywords' | 'allProducts' | 'productIds'>

/**
 * What `GET /api/demos/:id/run` answers: the run (null before it starts), the answers Rescue Me searches, and
 * whether copied documentation covers the demo's products (v1.510.0), so Rescue Me offers to search it, and
 * whether the caller can ask the AI Assistant for a short answer from what was found (v1.511.0): the owner only,
 * while the AI Assistant, the Rescue Me feature and the team's AI switch are on and within budget. `scripts`
 * (v1.568.0) is what each use case of the demo's products picked to say: value statements, stories and questions.
 */
export interface DemoRunView {
  run: DemoRun | null
  rescue: DemoRunRescue[]
  docs: boolean
  ask: boolean
  scripts: DemoUseCaseScript[]
}

/** The most documentation passages Rescue Me shows for one question. */
export const DEMO_RUN_DOC_HITS = 4

/** What one Ask AI click reads: the same passages Find shows, each cut to this length, and the best saved answers. */
export const DEMO_RUN_ASK_PASSAGE_CHARS = 1500
export const DEMO_RUN_ASK_ANSWERS = 3
export const DEMO_RUN_ASK_QUESTION_MAX = 300
export const DEMO_RUN_ASK_ANSWER_MAX = 1200

/** A page the AI answer drew on. A saved Rescue Me answer has no page, so `url` is null. */
export interface DemoRunAskSource {
  title: string
  url: string | null
}

/** What `POST /api/demos/:id/run/ask` answers. `covered` is false when the material did not answer the question. */
export interface DemoRunAskResult {
  answer: string
  covered: boolean
  sources: DemoRunAskSource[]
}

/**
 * Reads the AI's JSON answer: `{ answer, covered, used }`, where `used` holds the numbers of the pieces of material
 * it drew on (1-based, at most `pieces`). Null when it is not that shape or the answer is empty.
 */
export function parseRescueAsk(text: string, pieces: number): { answer: string; covered: boolean; used: number[] } | null {
  let raw: unknown
  try {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    raw = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const v = raw as Record<string, unknown>
  const answer = typeof v['answer'] === 'string' ? v['answer'].trim().slice(0, DEMO_RUN_ASK_ANSWER_MAX) : ''
  if (!answer) return null
  const used = Array.isArray(v['used'])
    ? [...new Set(v['used'].filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= pieces))]
    : []
  return { answer, covered: v['covered'] === true, used }
}

export const DEMO_RUN_STEP_NOTE_MAX = 2000
/** The most steps, notes or competitors one run keeps (a plan is far shorter). */
export const DEMO_RUN_KEYS_MAX = 300
export const DEMO_RUN_ID_MAX = 64
/** The most seconds one step can hold: a day. */
export const DEMO_RUN_STEP_SECONDS_MAX = 86_400

export const EMPTY_RUN_STATE: DemoRunState = { currentStepId: null, stepSeconds: {}, skippedStepIds: [], stepNotes: {}, competitorIds: [] }

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= DEMO_RUN_ID_MAX
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function idList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter(isId))].slice(0, DEMO_RUN_KEYS_MAX)
}

/**
 * A run state from whatever was stored or sent: unknown keys dropped, ids and
 * counts bounded, seconds whole and never negative, blank notes left out.
 */
export function cleanRunState(input: unknown): DemoRunState {
  const src = isRecord(input) ? input : {}
  const stepSeconds = new Map<string, number>()
  if (isRecord(src['stepSeconds'])) {
    for (const [id, raw] of Object.entries(src['stepSeconds'])) {
      if (stepSeconds.size === DEMO_RUN_KEYS_MAX) break
      if (!isId(id) || typeof raw !== 'number' || !Number.isFinite(raw)) continue
      const seconds = Math.min(DEMO_RUN_STEP_SECONDS_MAX, Math.max(0, Math.round(raw)))
      if (seconds > 0) stepSeconds.set(id, seconds)
    }
  }
  const stepNotes = new Map<string, string>()
  if (isRecord(src['stepNotes'])) {
    for (const [id, raw] of Object.entries(src['stepNotes'])) {
      if (stepNotes.size === DEMO_RUN_KEYS_MAX) break
      if (!isId(id) || typeof raw !== 'string') continue
      const note = raw.slice(0, DEMO_RUN_STEP_NOTE_MAX)
      if (note.trim()) stepNotes.set(id, note)
    }
  }
  return {
    currentStepId: isId(src['currentStepId']) ? src['currentStepId'] : null,
    stepSeconds: Object.fromEntries(stepSeconds),
    skippedStepIds: idList(src['skippedStepIds']),
    stepNotes: Object.fromEntries(stepNotes),
    competitorIds: idList(src['competitorIds']),
  }
}

const ms = (v: string | Date): number => (v instanceof Date ? v.getTime() : Date.parse(v))

/** Paused seconds up to `now`, counting a pause still open. */
export function runPausedSeconds(run: Pick<DemoRun, 'pausedAt' | 'pausedSeconds'>, now: Date = new Date()): number {
  const open = run.pausedAt ? Math.max(0, (now.getTime() - ms(run.pausedAt)) / 1000) : 0
  return Math.round(run.pausedSeconds + open)
}

/**
 * Seconds presented: from the start to the end (or to now), less the time paused. After an automatic end the
 * stored figure wins (v1.565.0), which is at most the meeting's length.
 */
export function runElapsedSeconds(
  run: Pick<DemoRun, 'startedAt' | 'endedAt' | 'pausedAt' | 'pausedSeconds'> & Partial<Pick<DemoRun, 'presentedSeconds'>>,
  now: Date = new Date(),
): number {
  if (run.endedAt && run.presentedSeconds != null) return Math.max(0, Math.round(run.presentedSeconds))
  const end = run.endedAt ? new Date(ms(run.endedAt)) : now
  const total = (end.getTime() - ms(run.startedAt)) / 1000
  return Math.max(0, Math.round(total - runPausedSeconds(run, end)))
}

/** "4:05", or "1:02:09" from an hour up. */
export function formatRunClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`
}

export type RunPace = 'ok' | 'close' | 'over'

/** How the time spent compares with the time planned: "close" in the last tenth, "over" past it. */
export function runPace(seconds: number, targetMinutes: number): RunPace {
  const target = targetMinutes * 60
  if (target <= 0) return 'ok'
  return seconds > target ? 'over' : seconds >= target * 0.9 ? 'close' : 'ok'
}

/**
 * What a run came to against the plan's steps: which were shown (time on them
 * and not skipped), which were skipped and which were never reached.
 */
export function summarizeRun<S extends { id: string; durationMinutes: number }>(steps: readonly S[], state: DemoRunState): {
  shown: S[]
  skipped: S[]
  notReached: S[]
  plannedMinutes: number
} {
  const skippedIds = new Set(state.skippedStepIds)
  const shown: S[] = []
  const skipped: S[] = []
  const notReached: S[] = []
  for (const s of steps) {
    if (skippedIds.has(s.id)) skipped.push(s)
    else if ((state.stepSeconds[s.id] ?? 0) > 0) shown.push(s)
    else notReached.push(s)
  }
  return { shown, skipped, notReached, plannedMinutes: steps.filter((s) => !skippedIds.has(s.id)).reduce((n, s) => n + s.durationMinutes, 0) }
}

/**
 * A run paused longer than this ends on its own (v1.552.0, the
 * demo_run_auto_end job). Since v1.558.0 it ends when the limit ran out
 * (pause + 6 hours) with those hours counted as paused, so the paused time is
 * the real one; the run is marked autoEnded and the Audit Log records it as
 * ended automatically. Since v1.565.0 any automatic end counts at most the
 * meeting's length as presented (autoEndPresentedSeconds()).
 */
export const DEMO_AUTO_END_PAUSE_HOURS = 6

/**
 * A run still live this long after its meeting's scheduled end ends on its own (v1.565.0, the same job). The
 * meeting's end is its start plus its length (60 minutes when none was set); a run started after that, or a demo
 * with no meeting time, counts the meeting from the run's start instead. The run ends when the limit ran out.
 */
export const DEMO_AUTO_END_OVERRUN_HOURS = 2

/** The meeting length used when a demo has none set, as everywhere else (demoMeetingEnd()). */
export const DEMO_DEFAULT_MEETING_MINUTES = 60

/** Why the app ended a run: paused past DEMO_AUTO_END_PAUSE_HOURS, or live past DEMO_AUTO_END_OVERRUN_HOURS. */
export type DemoAutoEndReason = 'paused' | 'overran'

/** A stored reason as the type, or null. */
export function cleanAutoEndReason(v: unknown): DemoAutoEndReason | null {
  return v === 'paused' || v === 'overran' ? v : null
}

/**
 * When a live run ends on its own: DEMO_AUTO_END_OVERRUN_HOURS after the meeting's end, the meeting being counted
 * from its scheduled start or, when that is missing or earlier than the run's start, from the run's start.
 */
export function runOverrunDeadline(d: { scheduledStart: string | Date | null; meetingMinutes: number | null; runStartedAt: string | Date }): Date {
  const started = ms(d.runStartedAt)
  const scheduled = d.scheduledStart ? ms(d.scheduledStart) : started
  const from = Number.isFinite(scheduled) ? Math.max(scheduled, started) : started
  return new Date(from + ((d.meetingMinutes ?? DEMO_DEFAULT_MEETING_MINUTES) + DEMO_AUTO_END_OVERRUN_HOURS * 60) * 60_000)
}

/** Seconds an automatic end counts as presented: what was presented, at most the meeting's length. */
export function autoEndPresentedSeconds(presentedSeconds: number, meetingMinutes: number | null): number {
  return Math.max(0, Math.min(Math.round(presentedSeconds), (meetingMinutes ?? DEMO_DEFAULT_MEETING_MINUTES) * 60))
}
