import { Router } from 'express'
import { z } from 'zod'
import { requireAppAdmin, requireRole } from '../../middleware/rbac.js'
import { logAudit } from '../../services/audit/log.js'
import {
  getAppWhatChanged, getTeamWhatChanged, resetTeamWhatChanged, saveAppWhatChanged, saveTeamWhatChanged,
} from '../../services/config/whatChangedSettings.js'
import {
  WHAT_CHANGED_BOUNDS, WHAT_CHANGED_CHECKS, whatChangedProblems,
  type WhatChangedCheck, type WhatChangedNumberField, type WhatChangedSettings,
} from '../../../shared/whatChanged.js'

// Admin → Activities & Rules → What Changed (src/shared/whatChanged.ts).
// App-wide settings: anyone who can open Admin may read them (a Team Admin's
// page shows them as the defaults), only App Admins save. A team's own
// settings: that team's admins and App Admins (requireRole).
export const whatChangedRoutes = Router()

const numberFields = Object.keys(WHAT_CHANGED_BOUNDS) as WhatChangedNumberField[]
const bodySchema = z.object({
  ...Object.fromEntries(numberFields.map((f) => [f, z.number()])) as Record<WhatChangedNumberField, z.ZodNumber>,
  checks: z.object(
    Object.fromEntries(WHAT_CHANGED_CHECKS.map((c) => [c, z.boolean()])) as Record<WhatChangedCheck, z.ZodBoolean>,
  ),
})

function parseSettings(body: unknown): { value: WhatChangedSettings } | { error: string; fields?: string[] } {
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return { error: 'errors.what_changed.invalid' }
  const value = parsed.data as WhatChangedSettings
  const bad = whatChangedProblems(value)
  if (bad.length > 0) return { error: 'errors.what_changed.out_of_range', fields: bad }
  return { value }
}

whatChangedRoutes.get('/what-changed/settings', async (_req, res) => {
  res.json({ data: await getAppWhatChanged(), error: null, meta: {} })
})

whatChangedRoutes.put('/what-changed/settings', requireAppAdmin, async (req, res) => {
  const parsed = parseSettings(req.body)
  if ('error' in parsed) { res.status(400).json({ data: null, error: parsed.error, meta: { fields: parsed.fields ?? [] } }); return }
  const before = await getAppWhatChanged()
  await saveAppWhatChanged(parsed.value)
  await logAudit(req, {
    action: 'what_changed.update',
    targetType: 'system_setting',
    targetId: 'what_changed_settings',
    meta: { before, after: parsed.value },
  })
  res.json({ data: parsed.value, error: null, meta: {} })
})

whatChangedRoutes.get('/teams/:teamId/what-changed', requireRole('admin'), async (req, res) => {
  const teamId = String(req.params['teamId'])
  const [own, appDefaults] = await Promise.all([getTeamWhatChanged(teamId), getAppWhatChanged()])
  res.json({ data: { custom: own !== null, settings: own ?? appDefaults, appDefaults }, error: null, meta: {} })
})

whatChangedRoutes.put('/teams/:teamId/what-changed', requireRole('admin'), async (req, res) => {
  const teamId = String(req.params['teamId'])
  const parsed = parseSettings(req.body)
  if ('error' in parsed) { res.status(400).json({ data: null, error: parsed.error, meta: { fields: parsed.fields ?? [] } }); return }
  const before = await getTeamWhatChanged(teamId)
  await saveTeamWhatChanged(teamId, parsed.value, req.user?.id ?? null)
  await logAudit(req, {
    action: 'what_changed.team_update',
    targetType: 'team',
    targetId: teamId,
    meta: { before, after: parsed.value },
  })
  res.json({ data: { custom: true, settings: parsed.value, appDefaults: await getAppWhatChanged() }, error: null, meta: {} })
})

// Back to the app-wide settings.
whatChangedRoutes.delete('/teams/:teamId/what-changed', requireRole('admin'), async (req, res) => {
  const teamId = String(req.params['teamId'])
  const before = await getTeamWhatChanged(teamId)
  const removed = await resetTeamWhatChanged(teamId)
  if (removed) {
    await logAudit(req, { action: 'what_changed.team_reset', targetType: 'team', targetId: teamId, meta: { before } })
  }
  const appDefaults = await getAppWhatChanged()
  res.json({ data: { custom: false, settings: appDefaults, appDefaults }, error: null, meta: {} })
})
