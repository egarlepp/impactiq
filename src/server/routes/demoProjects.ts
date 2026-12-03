import { Router } from 'express'
import { loadDemo } from './demoRun.js'
import { demoProjects } from '../services/demos/projects.js'

// The Projects tab of a demo (docs/demos.md, v1.515.0), mounted at
// /api/demos/:id/projects behind the Demos switch and the "demos" page key
// (routes/demos.ts). Read only, for anyone who can read the demo; what it
// lists is narrowed to activities the caller may read (services/demos/projects.ts).
export const demoProjectsRouter = Router({ mergeParams: true })

// GET /api/demos/:id/projects — Projects on the demo's Opportunity and the
// earlier ones on its Account. No CRM, CriteriaIQ or AI call.
demoProjectsRouter.get('/', async (req, res) => {
  const row = await loadDemo(req, res, false)
  if (!row) return
  res.json({ data: await demoProjects(row, req.user!.id), error: null, meta: {} })
})
