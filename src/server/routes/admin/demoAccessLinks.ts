import { Router } from 'express'
import { z } from 'zod'
import { requireAppAdmin } from '../../middleware/rbac.js'
import { logAudit } from '../../services/audit/log.js'
import {
  AccessLinkError,
  createAccessLink,
  findDemoLeader,
  listAccessLinks,
  revokeAccessLink,
} from '../../services/demo/accessLinks.js'
import { ACCESS_LINK_DAY_CHOICES, ACCESS_LINK_LABEL_MAX } from '../../../shared/demoAccessLinks.js'

// Admin → Sample Data → Demo Data: personal access links to the demo leader
// account (v1.608.0). App Admin only, like the rest of Demo Data.
export const demoAccessLinkRoutes = Router()

// GET /api/admin/demo-data/access-links — every link, with whether there is
// a demo leader for them to open.
demoAccessLinkRoutes.get('/demo-data/access-links', requireAppAdmin, async (_req, res) => {
  const [links, leader] = await Promise.all([listAccessLinks(), findDemoLeader()])
  res.json({ data: links, error: null, meta: { hasLeader: !!leader } })
})

const CreateSchema = z.object({
  label: z.string().trim().min(1).max(ACCESS_LINK_LABEL_MAX),
  days: z.number().int().refine((d) => (ACCESS_LINK_DAY_CHOICES as readonly number[]).includes(d)),
})

// POST /api/admin/demo-data/access-links — make a link for one person. The
// token comes back this once; only its hash is kept.
demoAccessLinkRoutes.post('/demo-data/access-links', requireAppAdmin, async (req, res) => {
  const parsed = CreateSchema.safeParse(req.body ?? {})
  if (!parsed.success) { res.status(400).json({ data: null, error: 'errors.demo_access.label_invalid', meta: {} }); return }
  try {
    const created = await createAccessLink({ label: parsed.data.label, days: parsed.data.days, createdBy: req.user!.id })
    await logAudit(req, {
      action: 'demo_data.access_link.create',
      targetType: 'demo_access_link',
      targetId: created.id,
      meta: { label: parsed.data.label, days: parsed.data.days },
    })
    res.status(201).json({ data: { id: created.id, token: created.token, expiresAt: created.expiresAt.toISOString() }, error: null, meta: {} })
  } catch (err) {
    if (err instanceof AccessLinkError) { res.status(err.status).json({ data: null, error: err.code, meta: {} }); return }
    throw err
  }
})

// POST /api/admin/demo-data/access-links/:id/revoke — stop the link and sign
// out every session it opened.
demoAccessLinkRoutes.post('/demo-data/access-links/:id/revoke', requireAppAdmin, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params['id'])
  if (!id.success) { res.status(404).json({ data: null, error: 'errors.not_found', meta: {} }); return }
  const result = await revokeAccessLink(id.data)
  if (!result) { res.status(404).json({ data: null, error: 'errors.not_found', meta: {} }); return }
  await logAudit(req, {
    action: 'demo_data.access_link.revoke',
    targetType: 'demo_access_link',
    targetId: id.data,
    meta: { label: result.label, sessionsEnded: result.sessionsEnded },
  })
  res.json({ data: { id: id.data, sessionsEnded: result.sessionsEnded }, error: null, meta: {} })
})
