// Ends demo runs the presenter left going (demo_run_auto_end, every 15 minutes):
// - a run paused for more than DEMO_AUTO_END_PAUSE_HOURS (v1.552.0) ends when
//   that limit ran out, the pause counted as paused (v1.558.0);
// - a live run still going DEMO_AUTO_END_OVERRUN_HOURS after its meeting's
//   scheduled end (v1.565.0) ends when that limit ran out (runOverrunDeadline()).
// Either way the run is marked run_auto_ended with its reason, and only the
// meeting's length at most counts as presented (run_presented_seconds). Each one
// is recorded in the Audit Log as demo.run.auto_ended with no actor. Only the
// database is touched, so the job keeps running through a Scheduling pause.
import { and, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demos } from '../../../../drizzle/schema.js'
import { DEMO_AUTO_END_OVERRUN_HOURS, DEMO_AUTO_END_PAUSE_HOURS, DEMO_DEFAULT_MEETING_MINUTES } from '../../../shared/demoRun.js'
import { logSystemAudit } from '../audit/log.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'
import { isDemosEnabled } from './settings.js'

export interface DemoAutoEndResult { ended: number; paused: number; overran: number }

const meetingSeconds = sql<number>`(coalesce(${demos.meetingMinutes}, ${DEMO_DEFAULT_MEETING_MINUTES}) * 60)`
/** At most the meeting's length, from the seconds presented up to `until` (paused time before it left out). */
const cappedPresented = (until: ReturnType<typeof sql>) =>
  sql<number>`least(greatest(0, round(extract(epoch from (${until} - ${demos.runStartedAt})) - ${demos.runPausedSeconds}))::int, ${meetingSeconds})`

/** Ends every run paused longer than the limit. */
async function endPaused(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - DEMO_AUTO_END_PAUSE_HOURS * 60 * 60 * 1000)
  const limitSeconds = DEMO_AUTO_END_PAUSE_HOURS * 60 * 60
  // One statement: a presenter who resumes or ends at the same moment wins,
  // because the row no longer matches. Every SET reads the row as it was.
  const ended = await db.update(demos)
    .set({
      runEndedAt: sql`${demos.runPausedAt} + make_interval(secs => ${limitSeconds})`,
      runPausedSeconds: sql`${demos.runPausedSeconds} + ${limitSeconds}`,
      runPresentedSeconds: cappedPresented(sql`${demos.runPausedAt}`),
      runPausedAt: null, runAutoEnded: true, runAutoEndReason: 'paused', updatedAt: now,
    })
    .where(and(
      isNotNull(demos.runStartedAt), isNull(demos.runEndedAt),
      isNotNull(demos.runPausedAt), lte(demos.runPausedAt, cutoff),
    ))
    .returning({ id: demos.id, userId: demos.userId, teamId: demos.teamId, runEndedAt: demos.runEndedAt, presented: demos.runPresentedSeconds })
  for (const d of ended) {
    const endedAt = d.runEndedAt ?? now
    const pausedAt = new Date(endedAt.getTime() - limitSeconds * 1000)
    await logSystemAudit({
      action: 'demo.run.auto_ended',
      targetType: 'demo',
      targetId: d.id,
      meta: {
        reason: 'paused_too_long',
        pausedAt: pausedAt.toISOString(),
        endedAt: endedAt.toISOString(),
        pausedHours: Math.floor((now.getTime() - pausedAt.getTime()) / 3_600_000),
        limitHours: DEMO_AUTO_END_PAUSE_HOURS,
        presentedSeconds: d.presented,
        ownerUserId: d.userId,
        teamId: d.teamId,
      },
    })
  }
  return ended.length
}

/** Ends every live (not paused) run still going past its meeting's scheduled end plus the limit. */
async function endOverran(now: Date): Promise<number> {
  // runOverrunDeadline() in SQL: the meeting counted from its scheduled start,
  // or from the run's start when that is missing or later, plus its length and the limit.
  const deadline = sql`(greatest(coalesce(${demos.scheduledStart}, ${demos.runStartedAt}), ${demos.runStartedAt}) + make_interval(secs => ${meetingSeconds} + ${DEMO_AUTO_END_OVERRUN_HOURS * 3600}))`
  const ended = await db.update(demos)
    .set({
      runEndedAt: deadline,
      runPresentedSeconds: cappedPresented(deadline),
      runAutoEnded: true, runAutoEndReason: 'overran', updatedAt: now,
    })
    .where(and(
      isNotNull(demos.runStartedAt), isNull(demos.runEndedAt), isNull(demos.runPausedAt),
      sql`${deadline} <= ${now.toISOString()}::timestamptz`,
    ))
    .returning({
      id: demos.id, userId: demos.userId, teamId: demos.teamId, runEndedAt: demos.runEndedAt, runStartedAt: demos.runStartedAt,
      pausedSeconds: demos.runPausedSeconds, presented: demos.runPresentedSeconds, scheduledStart: demos.scheduledStart, meetingMinutes: demos.meetingMinutes,
    })
  for (const d of ended) {
    const endedAt = d.runEndedAt ?? now
    const clock = d.runStartedAt ? Math.max(0, Math.round((endedAt.getTime() - d.runStartedAt.getTime()) / 1000) - d.pausedSeconds) : null
    await logSystemAudit({
      action: 'demo.run.auto_ended',
      targetType: 'demo',
      targetId: d.id,
      meta: {
        reason: 'live_past_meeting_end',
        scheduledStart: d.scheduledStart?.toISOString() ?? null,
        meetingMinutes: d.meetingMinutes ?? DEMO_DEFAULT_MEETING_MINUTES,
        endedAt: endedAt.toISOString(),
        limitHours: DEMO_AUTO_END_OVERRUN_HOURS,
        clockSeconds: clock,
        presentedSeconds: d.presented,
        ownerUserId: d.userId,
        teamId: d.teamId,
      },
    })
  }
  return ended.length
}

/** Ends every run past either limit. Returns null when there was nothing to end. */
export async function endLongPausedRuns(opts: { now?: Date } = {}): Promise<DemoAutoEndResult | null> {
  if (!(await isDemosEnabled())) return null
  const now = opts.now ?? new Date()
  const startedAt = new Date()
  const paused = await endPaused(now)
  const overran = await endOverran(now)
  const ended = paused + overran
  if (ended === 0) return null
  await writeRun('demo_run_auto_end', startedAt, 'ok',
    `${ended} demo(s) ended: ${paused} paused more than ${DEMO_AUTO_END_PAUSE_HOURS} hours, ${overran} live ${DEMO_AUTO_END_OVERRUN_HOURS} hours past the meeting's end`,
    { ended, paused, overran })
  return { ended, paused, overran }
}

let stopFn: (() => void) | null = null
export function startDemoAutoEndWorker(): void {
  if (stopFn) return
  stopFn = scheduleJob('demo_run_auto_end', 15 * 60 * 1000, async () => {
    await endLongPausedRuns().catch(() => {})
  }, { firstRunDelayMs: 2 * 60 * 1000 })
}
