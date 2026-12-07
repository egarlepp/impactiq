// Ends demo runs left paused too long (v1.552.0). A run paused for more than
// DEMO_AUTO_END_PAUSE_HOURS ends when the limit ran out (v1.558.0): the pause
// counts as paused time up to that moment, so the presented time stays what it
// was and the Review shows the real pause. The run is marked run_auto_ended. Each one is
// recorded in the Audit Log as demo.run.auto_ended with no actor. Only the
// database is touched, so the job keeps running through a Scheduling pause.
import { and, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demos } from '../../../../drizzle/schema.js'
import { DEMO_AUTO_END_PAUSE_HOURS } from '../../../shared/demoRun.js'
import { logSystemAudit } from '../audit/log.js'
import { scheduleJob } from '../jobs/scheduler.js'
import { writeRun } from '../jobs/writeRun.js'
import { isDemosEnabled } from './settings.js'

export interface DemoAutoEndResult { ended: number }

/** Ends every run paused for more than the limit. Returns null when there was nothing to end. */
export async function endLongPausedRuns(opts: { now?: Date } = {}): Promise<DemoAutoEndResult | null> {
  if (!(await isDemosEnabled())) return null
  const now = opts.now ?? new Date()
  const cutoff = new Date(now.getTime() - DEMO_AUTO_END_PAUSE_HOURS * 60 * 60 * 1000)
  const startedAt = new Date()
  // One statement: a presenter who resumes or ends at the same moment wins,
  // because the row no longer matches. The run ends when the limit ran out.
  const limitSeconds = DEMO_AUTO_END_PAUSE_HOURS * 60 * 60
  const ended = await db.update(demos)
    .set({
      runEndedAt: sql`${demos.runPausedAt} + make_interval(secs => ${limitSeconds})`,
      runPausedSeconds: sql`${demos.runPausedSeconds} + ${limitSeconds}`,
      runPausedAt: null, runAutoEnded: true, updatedAt: now,
    })
    .where(and(
      isNotNull(demos.runStartedAt), isNull(demos.runEndedAt),
      isNotNull(demos.runPausedAt), lte(demos.runPausedAt, cutoff),
    ))
    .returning({ id: demos.id, userId: demos.userId, teamId: demos.teamId, runEndedAt: demos.runEndedAt })
  if (ended.length === 0) return null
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
        ownerUserId: d.userId,
        teamId: d.teamId,
      },
    })
  }
  await writeRun('demo_run_auto_end', startedAt, 'ok', `${ended.length} demo(s) ended after a pause of more than ${DEMO_AUTO_END_PAUSE_HOURS} hours`, { ended: ended.length })
  return { ended: ended.length }
}

let stopFn: (() => void) | null = null
export function startDemoAutoEndWorker(): void {
  if (stopFn) return
  stopFn = scheduleJob('demo_run_auto_end', 15 * 60 * 1000, async () => {
    await endLongPausedRuns().catch(() => {})
  }, { firstRunDelayMs: 2 * 60 * 1000 })
}
