import { Router } from 'express'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { activities, demos } from '../../../drizzle/schema.js'
import { queueCrmActivitySync } from '../services/crm/index.js'
import { loadDemo } from './demoRun.js'
import { rateLimit } from '../middleware/rate-limit.js'
import { GongError } from '../services/gong/client.js'
import { buildWrapupView, fillWrapup } from '../services/demos/wrapupFill.js'
import { DEMO_ASSESSMENT_SOURCES, DEMO_TRANSCRIPT_MAX_CHARS } from '../../shared/demoAssessment.js'
import {
  ACTIVITY_EFFORT_HOURS_MAX, DEMO_WRAPUP_FILL_PARTS, DEMO_WRAPUP_TEXT_MAX, applyWrapupToNotes, demoCanWrapUp, type DemoWrapupResult,
} from '../../shared/demoWrapup.js'

// The wrap-up of a demo into its activity (docs/demos.md, phase 4, v1.507.0),
// mounted at /api/demos/:id/wrapup behind the Demos switch and the "demos"
// page key (routes/demos.ts). Owner only, and only on their own activity,
// under the same 90-day edit rule as the activity itself. The text is put
// together on the client from what the owner ticked; this route never reads
// the presenter's step notes into the activity by itself. The only AI call is
// POST /fill, on the owner's click (services/demos/wrapupFill.ts).
export const demoWrapupRouter = Router({ mergeParams: true })

const EDIT_DAYS = 90

const bodySchema = z.object({
  text: z.string().trim().min(1).max(DEMO_WRAPUP_TEXT_MAX),
  // Quarter hours, as the activity form takes them. Left out, the hours stay as they are.
  effortHours: z.number().min(0.25).max(ACTIVITY_EFFORT_HOURS_MAX).refine((h) => Number.isInteger(h * 4)).optional(),
})

const fail = (error: string) => ({ data: null, error, meta: {} })

const fillParts = z.array(z.enum(DEMO_WRAPUP_FILL_PARTS)).min(1).max(DEMO_WRAPUP_FILL_PARTS.length)
  .transform((list) => DEMO_WRAPUP_FILL_PARTS.filter((p) => list.includes(p)))
const fillSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal(DEMO_ASSESSMENT_SOURCES[0]), transcript: z.string().min(1).max(DEMO_TRANSCRIPT_MAX_CHARS), parts: fillParts }),
  z.object({ source: z.literal(DEMO_ASSESSMENT_SOURCES[1]), parts: fillParts }),
])
// Each fill is one AI call: a few a minute per person is plenty.
const fillLimit = rateLimit({ windowMs: 60_000, max: 4, keyFn: (req) => req.user!.id })

// GET /api/demos/:id/wrapup — whether the owner can fill the fields from a
// transcript right now. Calls neither the AI provider nor the call recorder.
demoWrapupRouter.get('/', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  res.json({ data: await buildWrapupView(req.user!.id, row), error: null, meta: {} })
})

// POST /api/demos/:id/wrapup/fill — one AI read of a transcript (pasted,
// uploaded, or the calls linked to the demo's activity) for the ticked fields.
// The answer is a draft: nothing is saved and the transcript is not stored.
demoWrapupRouter.post('/fill', fillLimit, async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  const parsed = fillSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(fail('errors.demos.wrapup_invalid')); return }
  let result
  try {
    result = await fillWrapup(req.user!.id, row, parsed.data)
  } catch (err) {
    if (err instanceof GongError) { res.status(502).json(fail(err.code)); return }
    throw err
  }
  if (!result.ok) { res.status(result.status).json(fail(result.error)); return }
  res.json({ data: result.data, error: null, meta: {} })
})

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
