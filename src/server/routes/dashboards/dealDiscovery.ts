import { Router } from 'express'
import { z } from 'zod'
import { requireRole } from '../../middleware/rbac.js'
import { isDemoBriefLanguage } from '../../../shared/demoBrief.js'
import { dealDiscoveryView, readDealCalls } from '../../services/dashboards/dealDiscovery.js'

// The Deal Discovery Check on the deal window (v1.619.0,
// services/dashboards/dealDiscovery.ts). Leaders of the team only.
export const dealDiscoveryRoutes = Router()

// GET /deal-discovery?teamId=&oppId= : what the deal's calls covered so far. No AI call.
dealDiscoveryRoutes.get('/deal-discovery', requireRole('leader', 'admin'), async (req, res) => {
  const oppId = typeof req.query['oppId'] === 'string' ? req.query['oppId'] : ''
  if (!oppId) { res.status(404).json({ data: null, error: 'errors.not_found', meta: {} }); return }
  res.json({ data: await dealDiscoveryView(req.user!.id, String(req.query['teamId']), oppId), error: null, meta: {} })
})

// POST /deal-discovery { teamId, oppId, language } : reads the next few calls that haven't been read.
dealDiscoveryRoutes.post('/deal-discovery', requireRole('leader', 'admin'), async (req, res) => {
  const parsed = z.object({ teamId: z.string().uuid(), oppId: z.string().min(1).max(100), language: z.unknown() }).safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ data: null, error: 'errors.validation.team_id_required', meta: {} }); return }
  const { teamId, oppId, language } = parsed.data
  const result = await readDealCalls(req.user!.id, teamId, oppId, isDemoBriefLanguage(language) ? language : 'en')
  if (!result.ok) { res.status(result.status).json({ data: null, error: result.error, meta: {} }); return }
  res.json({ data: await dealDiscoveryView(req.user!.id, teamId, oppId), error: null, meta: {} })
})
