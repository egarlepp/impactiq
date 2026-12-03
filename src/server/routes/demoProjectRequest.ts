import { Router, type Response } from 'express'
import { z } from 'zod'
import { loadDemo } from './demoRun.js'
import { rateLimit } from '../middleware/rate-limit.js'
import { logAudit } from '../services/audit/log.js'
import { CriteriaIqError } from '../services/criteriaiq/client.js'
import { buildProjectRequestView, projectRequestOptions, sendProjectRequest } from '../services/demos/projectRequest.js'
import {
  PROJECT_REQUEST_ACCOUNT_QUERY_MAX, PROJECT_REQUEST_ACCOUNT_QUERY_MIN, PROJECT_REQUEST_SOLUTIONS_MAX, PROJECT_REQUEST_TEXT_MAX,
  isRequestDay, projectRequestProblem,
} from '../../shared/demoProjectRequest.js'

// A CriteriaIQ project request from a demo (docs/demos.md, phase 5, v1.514.0),
// mounted at /api/demos/:id/criteriaiq behind the Demos switch and the "demos"
// page key (routes/demos.ts). Anyone who can open the demo sees that a request
// was made; looking up accounts and sending the request are the owner's alone.
// The only place ImpactIQ writes to CriteriaIQ, and only on the owner's click.
export const demoProjectRequestRouter = Router({ mergeParams: true })

const fail = (error: string) => ({ data: null, error, meta: {} })
const positiveId = z.number().int().positive().max(2_147_483_647)
const day = z.string().refine(isRequestDay)
const bodySchema = z.object({
  accountId: positiveId,
  solutionIds: z.array(positiveId).min(1).max(PROJECT_REQUEST_SOLUTIONS_MAX),
  startDate: day,
  endDate: day,
  topReasons: z.string().trim().min(1).max(PROJECT_REQUEST_TEXT_MAX),
  compellingEvent: z.string().trim().min(1).max(PROJECT_REQUEST_TEXT_MAX),
})
// The account box looks CriteriaIQ up as the owner types; a request is one call.
const optionsLimit = rateLimit({ windowMs: 60_000, max: 40, keyFn: (req) => req.user!.id })
const sendLimit = rateLimit({ windowMs: 60_000, max: 6, keyFn: (req) => req.user!.id })

// CriteriaIQ said no in a way the owner can act on (409), is throttling (429),
// or could not be used at all (502).
const OWNER_CAN_FIX = new Set<string>([
  'errors.criteriaiq.request_requester_not_found', 'errors.criteriaiq.request_account_not_found',
  'errors.criteriaiq.request_unknown_solutions', 'errors.criteriaiq.request_conflict', 'errors.criteriaiq.request_rejected',
  'errors.criteriaiq.not_configured', 'errors.criteriaiq.request_key_missing',
])
function sendCriteriaIqError(res: Response, err: unknown): void {
  if (!(err instanceof CriteriaIqError)) throw err
  const status = err.code === 'errors.criteriaiq.request_rate_limited' ? 429 : OWNER_CAN_FIX.has(err.code) ? 409 : 502
  res.status(status).json(fail(err.code))
}

// GET /api/demos/:id/criteriaiq — the request made from this demo, and for the
// owner whether one can be made now. Calls nothing outside ImpactIQ.
demoProjectRequestRouter.get('/', async (req, res) => {
  const row = await loadDemo(req, res, false)
  if (!row) return
  res.json({ data: await buildProjectRequestView(req.user!.id, row), error: null, meta: {} })
})

// GET /api/demos/:id/criteriaiq/options?account= — CriteriaIQ's solutions, and
// with 2+ characters the accounts whose name matches.
demoProjectRequestRouter.get('/options', optionsLimit, async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  const raw = typeof req.query['account'] === 'string' ? req.query['account'].trim() : ''
  if (raw.length > PROJECT_REQUEST_ACCOUNT_QUERY_MAX) { res.status(400).json(fail('errors.demos.project_request_invalid')); return }
  try {
    const result = await projectRequestOptions(req.user!.id, row, raw.length >= PROJECT_REQUEST_ACCOUNT_QUERY_MIN ? raw : null)
    if (!result.ok) { res.status(result.status).json(fail(result.error)); return }
    res.json({ data: result.data, error: null, meta: {} })
  } catch (err) { sendCriteriaIqError(res, err) }
})

// POST /api/demos/:id/criteriaiq — files the request with CriteriaIQ under the
// owner's email. One per demo.
demoProjectRequestRouter.post('/', sendLimit, async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  const parsed = bodySchema.safeParse(req.body)
  if (!parsed.success || projectRequestProblem(parsed.data) !== null) { res.status(400).json(fail('errors.demos.project_request_invalid')); return }
  try {
    const result = await sendProjectRequest(req.user!.id, row, parsed.data)
    if (!result.ok) { res.status(result.status).json(fail(result.error)); return }
    await logAudit(req, {
      action: 'demo.criteriaiq_request', targetType: 'demo', targetId: row.id,
      meta: { requestId: result.data.id, solutions: parsed.data.solutionIds.length },
    })
    res.status(201).json({ data: result.data, error: null, meta: {} })
  } catch (err) { sendCriteriaIqError(res, err) }
})
