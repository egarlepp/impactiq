import { logAudit } from '../services/audit/log.js'
import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { asc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { activities, demoProducts, demoRescueAnswerProducts, demoRescueAnswers, demos } from '../../../drizzle/schema.js'
import { canSeeDemo, demosAccess } from '../services/demos/access.js'
import { docsAvailable, searchDocs } from '../services/docSources/search.js'
import { askRescue, canAskRescue } from '../services/demos/rescueAsk.js'
import { checksForDemo } from '../services/playbooks/prepSteps.js'
import { useCaseScripts } from '../services/playbooks/useCases.js'
import { cleanDemoScript } from '../../shared/demoScript.js'
import { rateLimit } from '../middleware/rate-limit.js'
import { emitDemoEvent } from '../services/webhooks/events.js'
import { DOC_SEARCH_QUERY_MAX } from '../../shared/docSources.js'
import {
  cleanAutoEndReason, cleanRunState, DEMO_DEFAULT_MEETING_MINUTES, DEMO_RUN_ABSENT_MAX, DEMO_RUN_EVENTS_MAX, DEMO_RUN_PERSON_KEY_MAX, DEMO_RUN_ASK_QUESTION_MAX, DEMO_RUN_DOC_HITS, DEMO_RUN_ID_MAX, DEMO_RUN_KEYS_MAX, DEMO_RUN_STEP_NOTE_MAX, DEMO_RUN_STEP_SECONDS_MAX,
  type DemoRun, type DemoRunEvent, type DemoRunRescue, type DemoRunState, type DemoRunView,
} from '../../shared/demoRun.js'

// Running a demo (docs/demos.md, phase 4), mounted at /api/demos/:id/run
// behind the Demos switch and the "demos" page key (routes/demos.ts). Anyone
// who can read the demo reads its run, without the presenter's step notes;
// only the owner starts, saves, pauses, ends or resets it. Rescue Me here is
// the word search over the saved answers, plus (v1.510.0) a full-text search
// of the documentation copied for the demo's products: no AI call. The one AI
// call in this file is POST /ask (v1.511.0), on the owner's click of Ask AI.
export const demoRunRouter = Router({ mergeParams: true })

type DemoRow = typeof demos.$inferSelect

const uuid = z.string().uuid()
const id = z.string().min(1).max(DEMO_RUN_ID_MAX)
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const forbidden = { data: null, error: 'errors.forbidden', meta: {} }
const invalid = { data: null, error: 'errors.demos.run_invalid', meta: {} }
const notRunning = { data: null, error: 'errors.demos.run_not_running', meta: {} }
const closed = { data: null, error: 'errors.demos.run_closed', meta: {} }

// Every field is optional, so moving a step sends only what changed.
const stateSchema = z.object({
  currentStepId: id.nullable(),
  stepSeconds: z.record(id, z.number().min(0).max(DEMO_RUN_STEP_SECONDS_MAX)).refine((v) => Object.keys(v).length <= DEMO_RUN_KEYS_MAX),
  skippedStepIds: z.array(id).max(DEMO_RUN_KEYS_MAX),
  stepNotes: z.record(id, z.string().max(DEMO_RUN_STEP_NOTE_MAX)).refine((v) => Object.keys(v).length <= DEMO_RUN_KEYS_MAX),
  competitorIds: z.array(id).max(DEMO_RUN_KEYS_MAX),
  absentPeople: z.array(z.string().min(1).max(DEMO_RUN_PERSON_KEY_MAX)).max(DEMO_RUN_ABSENT_MAX),
}).partial()

/**
 * The run state with `changes` laid over it and, when given, one timeline event added (v1.569.0), as one SQL
 * expression: a save and a pause that cross never drop each other's part, and the events are only ever added to
 * here, at the server's clock.
 */
function runStateWith(changes: Partial<DemoRunState>, event: DemoRunEvent | null) {
  const merged = sql`(${demos.runState} || ${JSON.stringify(changes)}::jsonb)`
  if (!event) return merged
  return sql`jsonb_set(${merged}, '{events}', coalesce(${demos.runState}->'events', '[]'::jsonb) || ${JSON.stringify([event])}::jsonb)`
}

/** A timeline event to record now, unless the run already holds as many as it keeps. */
const eventNow = (row: DemoRow, now: Date, kind: DemoRunEvent['kind'], stepId?: string): DemoRunEvent | null =>
  cleanRunState(row.runState).events.length >= DEMO_RUN_EVENTS_MAX ? null : { at: now.toISOString(), kind, ...(stepId ? { stepId } : {}) }

export async function loadDemo(req: Request, res: Response, write: boolean): Promise<DemoRow | null> {
  const demoId = uuid.safeParse((req.params as Record<string, string | undefined>)['id'])
  if (!demoId.success) { res.status(404).json(notFound); return null }
  const [row] = await db.select().from(demos).where(eq(demos.id, demoId.data)).limit(1)
  // A demo the caller may not see answers the same as one that does not exist.
  if (!row || !canSeeDemo(await demosAccess(req.user!.id), req.user!.id, row)) { res.status(404).json(notFound); return null }
  if (write && row.userId !== req.user!.id) { res.status(403).json(forbidden); return null }
  return row
}

/** The run as the caller gets it: the presenter's step notes go only to the presenter. */
function runOf(row: DemoRow, callerId: string): DemoRun | null {
  if (!row.runStartedAt) return null
  const state = cleanRunState(row.runState)
  return {
    startedAt: row.runStartedAt.toISOString(),
    endedAt: row.runEndedAt ? row.runEndedAt.toISOString() : null,
    pausedAt: row.runPausedAt ? row.runPausedAt.toISOString() : null,
    pausedSeconds: row.runPausedSeconds,
    pauseCount: row.runPauseCount,
    autoEnded: row.runAutoEnded,
    autoEndReason: cleanAutoEndReason(row.runAutoEndReason),
    presentedSeconds: row.runEndedAt ? row.runPresentedSeconds : null,
    meetingMinutes: row.meetingMinutes ?? DEMO_DEFAULT_MEETING_MINUTES,
    state: row.userId === callerId ? state : { ...state, stepNotes: {} },
  }
}

const send = (res: Response, row: DemoRow, callerId: string): void => {
  res.json({ data: runOf(row, callerId), error: null, meta: {} })
}

/** Seconds of a pause still open, to add to the paused total when it closes. */
const openPauseSeconds = (row: DemoRow, now: Date): number =>
  row.runPausedAt ? Math.max(0, Math.round((now.getTime() - row.runPausedAt.getTime()) / 1000)) : 0

const productIdsOf = async (demoId: string): Promise<string[]> =>
  (await db.select({ productId: demoProducts.productId }).from(demoProducts).where(eq(demoProducts.demoId, demoId))).map((p) => p.productId)

/** The Rescue Me answers for the demo's products: the ones for every product and the ones linked to one of them. */
async function rescueFor(productIds: readonly string[]): Promise<DemoRunRescue[]> {
  const [answers, links] = await Promise.all([
    db.select({
      id: demoRescueAnswers.id, question: demoRescueAnswers.question, answer: demoRescueAnswers.answer,
      keywords: demoRescueAnswers.keywords, allProducts: demoRescueAnswers.allProducts,
    }).from(demoRescueAnswers).where(isNotNull(demoRescueAnswers.approvedAt)).orderBy(asc(demoRescueAnswers.question)),
    productIds.length === 0 ? [] : db.select().from(demoRescueAnswerProducts).where(inArray(demoRescueAnswerProducts.productId, [...productIds])),
  ])
  const linked = new Map<string, string[]>()
  for (const l of links) linked.set(l.answerId, [...(linked.get(l.answerId) ?? []), l.productId])
  // An answer left with no product (its products were deleted) is not for every product, so it is not offered.
  return answers
    .map((a) => ({ ...a, productIds: linked.get(a.id) ?? [] }))
    .filter((a) => a.allProducts || a.productIds.length > 0)
}

/**
 * The CRM record the demo is for, for the Green room's link: the activity's own record, else the one picked on the
 * demo. Record ids go to the presenter only, and a record deleted in the CRM has nothing to open.
 */
async function recordOf(row: DemoRow, callerId: string): Promise<DemoRunView['record']> {
  if (row.userId !== callerId) return null
  const [activity] = row.activityId
    ? await db.select({ userId: activities.userId, type: activities.crmWhatType, id: activities.crmWhatId, deleted: activities.crmWhatDeleted })
      .from(activities).where(eq(activities.id, row.activityId)).limit(1)
    : []
  const own = activity?.userId === callerId && activity.id ? activity : null
  const { type, id: recordId, deleted } = own ?? { type: row.crmWhatType, id: row.crmWhatId, deleted: row.crmWhatDeleted }
  return recordId && !deleted && (type === 'Opportunity' || type === 'Account') ? { type, id: recordId } : null
}

// GET /api/demos/:id/run
demoRunRouter.get('/', async (req, res) => {
  const row = await loadDemo(req, res, false)
  if (!row) return
  const productIds = await productIdsOf(row.id)
  const [rescue, docs, scripts, checks, record] = await Promise.all([
    rescueFor(productIds), docsAvailable(productIds), useCaseScripts(productIds, cleanDemoScript(row.script)),
    checksForDemo(row.id), recordOf(row, req.user!.id),
  ])
  // Ask AI is offered only where it can run and has something to read.
  const ask = (docs || rescue.length > 0) && await canAskRescue(req.user!.id, row)
  const data: DemoRunView = { run: runOf(row, req.user!.id), rescue, docs, ask, scripts, checks, record }
  res.json({ data, error: null, meta: {} })
})

// GET /api/demos/:id/run/docs?q= — Rescue Me's second half: the passages of the
// copied documentation that answer a question, from the sources for the demo's
// products and the ones for every product. Anyone who can read the demo may
// ask. Postgres full-text search, no AI call, and only when Find is clicked.
const docSearchLimit = rateLimit({ windowMs: 60_000, max: 40, keyFn: (req) => req.user!.id })
demoRunRouter.get('/docs', docSearchLimit, async (req, res) => {
  const row = await loadDemo(req, res, false)
  if (!row) return
  const q = z.string().trim().min(1).max(DOC_SEARCH_QUERY_MAX).safeParse(typeof req.query['q'] === 'string' ? req.query['q'] : '')
  if (!q.success) { res.status(400).json(invalid); return }
  const hits = await searchDocs(q.data, { productIds: await productIdsOf(row.id), limit: DEMO_RUN_DOC_HITS })
  res.json({ data: hits, error: null, meta: {} })
})

// POST /api/demos/:id/run/ask — Ask AI: one short answer to the question from
// the saved answers and documentation passages Find shows for it. Owner only,
// one runAi() call per click, none when nothing was found. Nothing is stored.
const askLimit = rateLimit({ windowMs: 60_000, max: 6, keyFn: (req) => req.user!.id })
demoRunRouter.post('/ask', askLimit, async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  const parsed = z.object({ q: z.string().trim().min(1).max(DEMO_RUN_ASK_QUESTION_MAX) }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const productIds = await productIdsOf(row.id)
  const result = await askRescue(req.user!.id, row, parsed.data.q, { productIds, rescue: await rescueFor(productIds) })
  if (!result.ok) { res.status(result.status).json({ data: null, error: result.error, meta: {} }); return }
  res.json({ data: result.data, error: null, meta: {} })
})

// POST /api/demos/:id/run/start — starts the clock. Starting a run that is
// already going changes nothing, so a second click or a second window is safe.
demoRunRouter.post('/start', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (row.runStartedAt && !row.runEndedAt) { send(res, row, req.user!.id); return }
  if (row.status !== 'planned' || row.runEndedAt) { res.status(409).json(closed); return }
  const now = new Date()
  const [updated] = await db.update(demos).set({
    status: 'in_progress', runStartedAt: now, runEndedAt: null, runPausedAt: null, runPausedSeconds: 0, runPauseCount: 0, runAutoEnded: false, runAutoEndReason: null, runPresentedSeconds: null, runState: {}, updatedAt: now,
  }).where(eq(demos.id, row.id)).returning()
  await emitDemoEvent('demo.started', row.id)
  send(res, updated!, req.user!.id)
})

// PATCH /api/demos/:id/run — saves where the presenter is. Also after the
// run ended, so a step note can still be finished from the Review tab.
demoRunRouter.patch('/', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (!row.runStartedAt) { res.status(409).json(notRunning); return }
  const parsed = stateSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const current = cleanRunState(row.runState)
  const body = parsed.data
  // Only what was sent is written, cleaned the way the whole state is.
  const sent = cleanRunState(body)
  const open = !row.runEndedAt
  const changes: Partial<DemoRunState> = {
    // Once the run has ended its clock is closed: only the notes and competitors can still change.
    ...(open && body.currentStepId !== undefined ? { currentStepId: sent.currentStepId } : {}),
    ...(open && body.stepSeconds ? { stepSeconds: sent.stepSeconds } : {}),
    ...(open && body.skippedStepIds ? { skippedStepIds: sent.skippedStepIds } : {}),
    ...(open && body.absentPeople ? { absentPeople: sent.absentPeople } : {}),
    ...(body.stepNotes ? { stepNotes: sent.stepNotes } : {}),
    ...(body.competitorIds ? { competitorIds: sent.competitorIds } : {}),
  }
  const now = new Date()
  // Moving to another step is a dot on the run's timeline.
  const moved = changes.currentStepId && changes.currentStepId !== current.currentStepId ? eventNow(row, now, 'step', changes.currentStepId) : null
  const [updated] = await db.update(demos).set({ runState: runStateWith(changes, moved), updatedAt: now }).where(eq(demos.id, row.id)).returning()
  send(res, updated!, req.user!.id)
})

// POST /api/demos/:id/run/pause
demoRunRouter.post('/pause', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (!row.runStartedAt || row.runEndedAt) { res.status(409).json(notRunning); return }
  if (row.runPausedAt) { send(res, row, req.user!.id); return }
  const now = new Date()
  const [updated] = await db.update(demos).set({ runPausedAt: now, runPauseCount: sql`${demos.runPauseCount} + 1`, runState: runStateWith({}, eventNow(row, now, 'pause')), updatedAt: now }).where(eq(demos.id, row.id)).returning()
  send(res, updated!, req.user!.id)
})

// POST /api/demos/:id/run/resume
demoRunRouter.post('/resume', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (!row.runStartedAt || row.runEndedAt) { res.status(409).json(notRunning); return }
  if (!row.runPausedAt) { send(res, row, req.user!.id); return }
  const now = new Date()
  const [updated] = await db.update(demos).set({
    runPausedAt: null, runPausedSeconds: row.runPausedSeconds + openPauseSeconds(row, now), runState: runStateWith({}, eventNow(row, now, 'resume')), updatedAt: now,
  }).where(eq(demos.id, row.id)).returning()
  send(res, updated!, req.user!.id)
})

// POST /api/demos/:id/run/end — stops the clock; a pause still open is closed
// first. The demo then waits for its review (demoNeedsReview()).
demoRunRouter.post('/end', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (!row.runStartedAt) { res.status(409).json(notRunning); return }
  if (row.runEndedAt) { send(res, row, req.user!.id); return }
  const now = new Date()
  const [updated] = await db.update(demos).set({
    runEndedAt: now, runPausedAt: null, runPausedSeconds: row.runPausedSeconds + openPauseSeconds(row, now), updatedAt: now,
  }).where(eq(demos.id, row.id)).returning()
  // v1.552.0: logged so the Audit Log tells a presenter's End Demo apart from
  // a run the demo_run_auto_end job ended (demo.run.auto_ended).
  await logAudit(req, { action: 'demo.run.ended', targetType: 'demo', targetId: row.id, meta: { teamId: row.teamId } })
  send(res, updated!, req.user!.id)
})

// POST /api/demos/:id/run/reset — throws the run away and puts the demo back
// to planned, for a run started by mistake (a rehearsal is never saved, see
// src/shared/demoRehearsal.ts). Not once the demo has its review: the review would then describe a run that is gone.
demoRunRouter.post('/reset', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (row.disposition || row.status === 'completed' || row.status === 'abandoned') { res.status(409).json(closed); return }
  const [updated] = await db.update(demos).set({
    status: 'planned', runStartedAt: null, runEndedAt: null, runPausedAt: null, runPausedSeconds: 0, runPauseCount: 0, runAutoEnded: false, runAutoEndReason: null, runPresentedSeconds: null, runState: {}, updatedAt: new Date(),
  }).where(eq(demos.id, row.id)).returning()
  send(res, updated!, req.user!.id)
})
