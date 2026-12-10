import { Router } from 'express'
import { z } from 'zod'
import { requireAppAdmin } from '../../middleware/rbac.js'
import { logAudit } from '../../services/audit/log.js'
import { getDemosSettings, setDemosSettings } from '../../services/demos/settings.js'
import { DEMOS_TRANSCRIPT_WARN_MB_MAX } from '../../../shared/demos.js'

// Admin → Integrations → Demo Settings (src/shared/demos.ts). App Admin only:
// the switch shows or hides Demos for every team. Everyone reads it via
// GET /api/demos/settings.
export const demosAdminRoutes = Router()

demosAdminRoutes.get('/demos/settings', requireAppAdmin, async (_req, res) => {
  res.json({ data: await getDemosSettings(), error: null, meta: {} })
})

demosAdminRoutes.put('/demos/settings', requireAppAdmin, async (req, res) => {
  const parsed = z.object({
    enabled: z.boolean().optional(),
    transcriptWarnMb: z.number().int().min(1).max(DEMOS_TRANSCRIPT_WARN_MB_MAX).optional(),
  }).refine((v) => v.enabled !== undefined || v.transcriptWarnMb !== undefined).safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ data: null, error: 'errors.demos.settings_invalid', meta: {} }); return }
  const { before, after } = await setDemosSettings({
    ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
    ...(parsed.data.transcriptWarnMb !== undefined ? { transcriptWarnMb: parsed.data.transcriptWarnMb } : {}),
  })
  await logAudit(req, {
    action: 'demos.settings.update',
    targetType: 'system_setting',
    targetId: 'demos_settings',
    meta: { before, after },
  })
  res.json({ data: after, error: null, meta: {} })
})
