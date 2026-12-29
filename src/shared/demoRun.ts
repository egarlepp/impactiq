// Running a demo (docs/demos.md, phase 4, v1.503.0): the presenter starts the
// run, walks the plan's steps and ends it. The run keeps a clock (paused time
// does not count), the seconds spent on each step, the steps skipped, a note
// per step and the competitors that came up. The plan itself is still never
// stored: the run only points at steps by id, and a step deleted since is
// simply no longer listed.
import type { DemoRunCheck } from './demoPrepSteps.js'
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
  /**
   * When the presenter moved to a step, paused and resumed (v1.569.0), oldest first. Written by the server only,
   * at its own clock; a run from before this has none and its timeline shows no dots.
   */
  events: DemoRunEvent[]
  /** People listed on the call the presenter marked as not there (v1.569.0), by demoPersonKey(). */
  absentPeople: string[]
}

/** One moment of the run for its timeline. `stepId` is the step moved to, on a `step` event. */
export interface DemoRunEvent {
  at: string
  kind: 'step' | 'pause' | 'resume'
  stepId?: string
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
  /** v1.638.0: the Green room's checklist (Playbooks → Before You Share) for this demo's products. */
  checks: DemoRunCheck[]
  /** The CRM record the demo is for, so the presenter can open it. Sent to the presenter only; null when it was deleted. */
  record: { type: 'Opportunity' | 'Account'; id: string } | null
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

/** The most timeline events one run keeps; later ones are not recorded. */
export const DEMO_RUN_EVENTS_MAX = 400
/** The most people one run can mark as not on the call, and the longest key. */
export const DEMO_RUN_ABSENT_MAX = 100
export const DEMO_RUN_PERSON_KEY_MAX = 160

export const EMPTY_RUN_STATE: DemoRunState = { currentStepId: null, stepSeconds: {}, skippedStepIds: [], stepNotes: {}, competitorIds: [], events: [], absentPeople: [] }

/**
 * The key a run marks a listed person by: their side and name, or the persona when the demo lists it with no name.
 * Never an email, and it holds no more than the demo already shows.
 */
export function demoPersonKey(side: 'customer' | 'partner' | 'role', name: string): string {
  return `${side}:${name.trim().toLowerCase()}`.slice(0, DEMO_RUN_PERSON_KEY_MAX)
}

/** Stored events as the type: known kinds with a real time, in time order, at most DEMO_RUN_EVENTS_MAX. */
export function cleanRunEvents(input: unknown): DemoRunEvent[] {
  if (!Array.isArray(input)) return []
  const out: DemoRunEvent[] = []
  for (const raw of input) {
    if (out.length === DEMO_RUN_EVENTS_MAX) break
    if (!isRecord(raw)) continue
    const kind = raw['kind']
    const at = typeof raw['at'] === 'string' ? Date.parse(raw['at']) : NaN
    if ((kind !== 'step' && kind !== 'pause' && kind !== 'resume') || !Number.isFinite(at)) continue
    const stepId = raw['stepId']
    if (kind === 'step' && !isId(stepId)) continue
    out.push(kind === 'step' ? { at: new Date(at).toISOString(), kind, stepId: stepId as string } : { at: new Date(at).toISOString(), kind })
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** Person keys from whatever was stored or sent: strings of a sane length, each once. */
export function cleanAbsentPeople(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const keys = input.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= DEMO_RUN_PERSON_KEY_MAX)
  return [...new Set(keys)].slice(0, DEMO_RUN_ABSENT_MAX)
}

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
    events: cleanRunEvents(src['events']),
    absentPeople: cleanAbsentPeople(src['absentPeople']),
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

// The run's timeline and the time signals (v1.569.0). The timeline runs on the wall clock from the run's start, so a
// pause has a width; the signals count down to when the demo should be over: the time planned plus the time paused,
// or the meeting's scheduled end when that comes sooner.

export type RunSignal = 'ten' | 'five'

/** Seconds before the end at which each signal starts. */
export const RUN_SIGNAL_SECONDS: Record<RunSignal, number> = { ten: 600, five: 300 }

/**
 * When the demo should be over, in seconds from the run's start: the planned minutes plus the time paused so far, or
 * the meeting's scheduled end when it is sooner and still after the start.
 */
export function runDeadlineSeconds(d: { startedAt: string | Date; plannedMinutes: number; pausedSeconds: number; scheduledStart: string | Date | null; meetingMinutes: number | null }): number {
  const planned = Math.max(0, d.plannedMinutes) * 60 + Math.max(0, d.pausedSeconds)
  if (!d.scheduledStart) return planned
  const meetingEnd = (ms(d.scheduledStart) + (d.meetingMinutes ?? DEMO_DEFAULT_MEETING_MINUTES) * 60_000 - ms(d.startedAt)) / 1000
  return Number.isFinite(meetingEnd) && meetingEnd > 0 ? Math.min(planned, Math.round(meetingEnd)) : planned
}

/**
 * The signal showing with `leftSeconds` to go out of a run of `deadlineSeconds`. A signal is only for a run at least
 * twice as long as its warning, so a 10 minute rehearsal does not open on "10 minutes left".
 */
export function runSignal(leftSeconds: number, deadlineSeconds: number): RunSignal | null {
  if (leftSeconds <= RUN_SIGNAL_SECONDS.five && deadlineSeconds >= RUN_SIGNAL_SECONDS.five * 2) return 'five'
  if (leftSeconds <= RUN_SIGNAL_SECONDS.ten && deadlineSeconds >= RUN_SIGNAL_SECONDS.ten * 2) return 'ten'
  return null
}

/** A stretch of the run on its timeline, in seconds from the start: on a step (null before the first), or paused. */
export interface RunSpan {
  kind: 'step' | 'pause'
  stepId: string | null
  from: number
  to: number
}

/** A dot on the timeline, in seconds from the start. */
export interface RunMark {
  kind: 'step' | 'pause' | 'resume'
  at: number
  stepId: string | null
}

/**
 * The run so far as stretches and dots, from its recorded events. The first step change is the step the run opened
 * on, so it is no dot. Stretches under a second are dropped.
 */
export function runTimeline(run: Pick<DemoRun, 'startedAt' | 'endedAt'> & { state: Pick<DemoRunState, 'events'> }, now: Date = new Date()): { spans: RunSpan[]; marks: RunMark[]; total: number } {
  const start = ms(run.startedAt)
  const total = Math.max(0, ((run.endedAt ? ms(run.endedAt) : now.getTime()) - start) / 1000)
  const spans: RunSpan[] = []
  const marks: RunMark[] = []
  let from = 0
  let stepId: string | null = null
  let paused = false
  let seenStep = false
  const close = (to: number) => {
    if (to - from >= 1) spans.push({ kind: paused ? 'pause' : 'step', stepId: paused ? null : stepId, from, to })
    from = Math.max(from, to)
  }
  for (const e of run.state.events) {
    const at = Math.min(total, Math.max(from, (ms(e.at) - start) / 1000))
    if (e.kind === 'step') {
      const next = e.stepId ?? null
      // The first one is the step the run opened on: it counts from the start and is no dot.
      if (!seenStep) { seenStep = true; stepId = next; continue }
      if (next === stepId) continue
      if (!paused) close(at)
      marks.push({ kind: 'step', at, stepId: next })
      stepId = next
    } else if (e.kind === 'pause' && !paused) {
      close(at)
      paused = true
      marks.push({ kind: 'pause', at, stepId: null })
    } else if (e.kind === 'resume' && paused) {
      close(at)
      paused = false
      marks.push({ kind: 'resume', at, stepId: null })
    }
  }
  close(total)
  return { spans, marks, total }
}
