import { Router } from 'express'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { playbookSetupStatus } from '../../services/playbooks/setupStatus.js'

// GET /api/playbooks/setup (v1.591.0): what is written in Playbooks across the whole install, by product,
// for the Setup Guide and the Demo Readiness table on Products. Page key only, not the Demos switch: the
// answer says whether Demos is on, which is itself the guide's first step. Counts only, no content.
export const playbookSetupRoutes = Router()

playbookSetupRoutes.get('/setup', requirePlaybooks, async (_req, res) => {
  res.json({ data: await playbookSetupStatus(), error: null, meta: {} })
})
