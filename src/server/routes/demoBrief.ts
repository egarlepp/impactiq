import { Router } from 'express'
import { z } from 'zod'
import { loadDemo } from './demoRun.js'
import { rateLimit } from '../middleware/rate-limit.js'
import { buildBriefView, writeBrief } from '../services/demos/prepBrief.js'
import { DEMO_BRIEF_LANGUAGES, type DemoBriefLanguage } from '../../shared/demoBrief.js'

// The prep brief of a demo (docs/demos.md, phase 5, v1.513.0), mounted at
// /api/demos/:id/brief behind the Demos switch and the "demos" page key
// (routes/demos.ts). The brief is the owner's alone: anyone else who can read
// the demo gets an empty view. The only AI call is POST /, on the owner's click.
export const demoBriefRouter = Router({ mergeParams: true })

const fail = (error: string) => ({ data: null, error, meta: {} })
const bodySchema = z.object({
  language: z.enum(Object.keys(DEMO_BRIEF_LANGUAGES) as [DemoBriefLanguage, ...DemoBriefLanguage[]]).default('en'),
})
// Each brief is one AI call: a few a minute per person is plenty.
const writeLimit = rateLimit({ windowMs: 60_000, max: 4, keyFn: (req) => req.user!.id })

// GET /api/demos/:id/brief — the stored brief and whether a new one can be
// written right now. Calls no AI provider.
demoBriefRouter.get('/', async (req, res) => {
  const row = await loadDemo(req, res, false)
  if (!row) return
  res.json({ data: await buildBriefView(req.user!.id, row), error: null, meta: {} })
})

// POST /api/demos/:id/brief — one AI call writes the brief from what ImpactIQ
// already holds for the demo and saves it, replacing the brief before.
demoBriefRouter.post('/', writeLimit, async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) { res.status(400).json(fail('errors.demos.brief_invalid')); return }
  const result = await writeBrief(req.user!.id, row, parsed.data.language)
  if (!result.ok) { res.status(result.status).json(fail(result.error)); return }
  res.json({ data: result.data, error: null, meta: {} })
})
