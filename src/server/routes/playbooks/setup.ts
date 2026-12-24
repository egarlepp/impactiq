import { Router } from 'express'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { loadSkillCoverage } from '../../services/skills/coverage.js'
import { playbookSetupStatus } from '../../services/playbooks/setupStatus.js'

// GET /api/playbooks/setup (v1.591.0): what is written in Playbooks across the whole install, by product,
// for the Setup Guide and the Demo Readiness table on Products. Page key only, not the Demos switch: the
// answer says whether Demos is on, which is itself the guide's first step. Counts only, no content.
export const playbookSetupRoutes = Router()

playbookSetupRoutes.get('/setup', requirePlaybooks, async (_req, res) => {
  res.json({ data: await playbookSetupStatus(), error: null, meta: {} })
})

// GET /api/playbooks/skill-coverage (v1.622.0): the weak skills with nothing
// written to practice with, for the card under Demo Readiness. Answers
// `visible: false` to someone who may not see assessment scores.
playbookSetupRoutes.get('/skill-coverage', requirePlaybooks, async (req, res) => {
  res.json({ data: await loadSkillCoverage(req.user!.id), error: null, meta: {} })
})
