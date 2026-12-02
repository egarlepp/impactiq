import { Router } from 'express'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { activities, demos } from '../../../drizzle/schema.js'
import { queueCrmActivitySync } from '../services/crm/index.js'
import { loadDemo } from './demoRun.js'
import {
  ACTIVITY_EFFORT_HOURS_MAX, DEMO_WRAPUP_TEXT_MAX, applyWrapupToNotes, demoCanWrapUp, type DemoWrapupResult,
} from '../../shared/demoWrapup.js'

// The wrap-up of a demo into its activity (docs/demos.md, phase 4, v1.507.0),
// mounted at /api/demos/:id/wrapup behind the Demos switch and the "demos"
// page key (routes/demos.ts). Owner only, and only on their own activity,
// under the same 90-day edit rule as the activity itself. The text is put
// together on the client from what the owner ticked; this route never reads
// the presenter's step notes into the activity by itself. No AI call.
export const demoWrapupRouter = Router({ mergeParams: true })

const EDIT_DAYS = 90

const bodySchema = z.object({
  text: z.string().trim().min(1).max(DEMO_WRAPUP_TEXT_MAX),
  // Quarter hours, as the activity form takes them. Left out, the hours stay as they are.
  effortHours: z.number().min(0.25).max(ACTIVITY_EFFORT_HOURS_MAX).refine((h) => Number.isInteger(h * 4)).optional(),
})

const fail = (error: string) => ({ data: null, error, meta: {} })

// POST /api/demos/:id/wrapup
demoWrapupRouter.post('/', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (!demoCanWrapUp(row)) { res.status(409).json(fail('errors.demos.wrapup_too_early')); return }
  const parsed = bodySchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(fail('errors.demos.wrapup_invalid')); return }
  if (!row.activityId) { res.status(409).json(fail('errors.demos.wrapup_no_activity')); return }
  const [activity] = await db.select().from(activities)
    .where(and(eq(activities.id, row.activityId), eq(activities.isArchived, false))).limit(1)
  // The demo's owner logged the activity; anything else is treated as no activity to write to.
  if (!activity || activity.userId !== req.user!.id) { res.status(409).json(fail('errors.demos.wrapup_no_activity')); return }
  if ((Date.now() - activity.createdAt.getTime()) / 86_400_000 > EDIT_DAYS) {
    res.status(403).json(fail('errors.activities.read_only_after_90_days'))
    return
  }
  const notes = applyWrapupToNotes(activity.notes ?? '', row.wrapupText, parsed.data.text)
  if (notes === null) { res.status(400).json(fail('errors.demos.wrapup_too_long')); return }

  // A submitted activity linked to a CRM record goes back through the normal write-back queue.
  const resync = activity.status === 'submitted' && !!activity.crmWhatId
  const now = new Date()
  const hours = parsed.data.effortHours
  await db.transaction(async (tx) => {
    await tx.update(activities).set({
      notes,
      ...(hours !== undefined && { effortHours: String(hours) }),
      ...(resync && { crmSyncStatus: 'pending' as const, crmSyncError: null, crmSyncAttempts: 0, crmNextRetryAt: null }),
      updatedAt: now,
    }).where(eq(activities.id, activity.id))
    await tx.update(demos).set({ wrapupAt: now, wrapupText: parsed.data.text, updatedAt: now }).where(eq(demos.id, row.id))
  })
  if (resync) queueCrmActivitySync(activity.id)

  const data: DemoWrapupResult = {
    wrappedUpAt: now.toISOString(),
    effortHours: hours ?? Number(activity.effortHours),
    resynced: resync,
  }
  res.json({ data, error: null, meta: {} })
})
