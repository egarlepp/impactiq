import { Router } from 'express'
import { z } from 'zod'
import { requireAppAdmin } from '../../middleware/rbac.js'
import { logAudit } from '../../services/audit/log.js'
import {
  activeStageCrm, getStageOutcomeSettings, listSalesStages, saveStageOutcomeSettings,
} from '../../services/crm/stageOutcomes.js'
import { STAGE_NAME_MAX, STAGE_OUTCOMES, stageKey } from '../../../shared/stageOutcomes.js'

// Admin → Activities and Rules → Sales Stages (src/shared/stageOutcomes.ts).
// App Admin only: one setting decides Influenced Pipeline and Impacted ACV on
// every team's screens. Everyone reads the result via GET /api/crm/stage-outcomes.
export const salesStagesRoutes = Router()

const bodySchema = z.object({
  stages: z.array(z.object({
    stage: z.string().trim().min(1).max(STAGE_NAME_MAX),
    outcome: z.enum(STAGE_OUTCOMES),
  })).max(2000),
})

salesStagesRoutes.get('/sales-stages', requireAppAdmin, async (_req, res) => {
  res.json({ data: await listSalesStages(), error: null, meta: {} })
})

// Saves the active CRM's stages as sent: the page always sends every stage it
// shows, so a stage left out is one the admin no longer wants set.
salesStagesRoutes.put('/sales-stages', requireAppAdmin, async (req, res) => {
  const parsed = bodySchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ data: null, error: 'errors.sales_stages.invalid', meta: {} }); return }
  const crm = await activeStageCrm()
  if (!crm) { res.status(409).json({ data: null, error: 'errors.sales_stages.no_crm', meta: {} }); return }

  const before = await getStageOutcomeSettings()
  const beforeBy = new Map(before[crm].map((s) => [stageKey(s.stage), s.outcome]))
  await saveStageOutcomeSettings({ ...before, [crm]: parsed.data.stages })
  const changed = parsed.data.stages
    .filter((s) => beforeBy.get(stageKey(s.stage)) !== s.outcome)
    .map((s) => ({ stage: s.stage, from: beforeBy.get(stageKey(s.stage)) ?? null, to: s.outcome }))
  await logAudit(req, {
    action: 'sales_stages.update',
    targetType: 'system_setting',
    targetId: 'crm_stage_outcomes',
    meta: { crm, changed: changed.slice(0, 200), stageCount: parsed.data.stages.length },
  })
  res.json({ data: await listSalesStages(), error: null, meta: {} })
})
