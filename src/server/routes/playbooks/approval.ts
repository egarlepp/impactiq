import { Router } from 'express'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  demoCompetitorCards, demoDiscoveryQuestions, demoObjections, demoOpenQuestions, demoOutcomes, demoPains, demoPrepSteps, demoRescueAnswers, demoReviewChoices, demoRoles, demoSteps,
  demoStories, demoUseCases, demoValueStatements,
} from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import type { ApprovalTable } from '../../middleware/playbookContent.js'
import { logAudit } from '../../services/audit/log.js'
import { approvalCaller, approvalsFor } from '../../services/playbooks/approval.js'
import { isApprovalKind, isContentApprover, type ApprovalKind } from '../../../shared/demoApproval.js'

// POST /api/playbooks/approval/:kind/:id { approved }: approve a piece of demo
// content, or send it back to User Created. One route for every content page
// (src/shared/demoApproval.ts). App Admins, Team Admins and Leaders only.
export const contentApprovalRoutes = Router()

const TABLES: Record<ApprovalKind, ApprovalTable> = {
  steps: demoSteps,
  discovery: demoDiscoveryQuestions,
  objections: demoObjections,
  competitors: demoCompetitorCards,
  rescue: demoRescueAnswers,
  roles: demoRoles,
  pains: demoPains,
  outcomes: demoOutcomes,
  open_questions: demoOpenQuestions,
  value_statements: demoValueStatements,
  stories: demoStories,
  use_cases: demoUseCases,
  review_choices: demoReviewChoices,
  prep_steps: demoPrepSteps,
}

const uuid = z.string().uuid()
const body = z.object({ approved: z.boolean() })
const notFound = { data: null, error: 'errors.not_found', meta: {} }

contentApprovalRoutes.post('/approval/:kind/:id', requireDemosEnabled, requirePlaybooks, async (req, res) => {
  const kind = req.params['kind']
  const id = uuid.safeParse(req.params['id'])
  if (!isApprovalKind(kind) || !id.success) { res.status(404).json(notFound); return }
  const parsed = body.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ data: null, error: 'errors.demos.content_cannot_approve', meta: {} }); return }
  const caller = await approvalCaller(req.user!.id)
  if (!isContentApprover(caller)) { res.status(403).json({ data: null, error: 'errors.demos.content_cannot_approve', meta: {} }); return }
  const table = TABLES[kind]
  const now = new Date()
  const approvedAt = parsed.data.approved ? now : null
  const approvedBy = parsed.data.approved ? caller.id : null
  const [row] = await db.update(table).set({ approvedAt, approvedBy })
    .where(eq(table.id, id.data))
    .returning({ id: table.id, createdBy: table.createdBy })
  if (!row) { res.status(404).json(notFound); return }
  await logAudit(req, {
    action: parsed.data.approved ? 'demo_content.approve' : 'demo_content.unapprove',
    targetType: 'demo_content',
    targetId: id.data,
    meta: { kind },
  })
  const createdBy = typeof row.createdBy === 'string' ? row.createdBy : null
  const [approval] = await approvalsFor([{ createdBy, approvedAt, approvedBy }], caller)
  res.json({ data: { id: id.data, approval }, error: null, meta: {} })
})
