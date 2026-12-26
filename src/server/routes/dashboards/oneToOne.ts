import { Router } from 'express'
import { z } from 'zod'
import { loadOneToOnePage, oneToOnePageTeamIds, oneToOnePeople } from '../../services/oneToOne/page.js'
import { resolveTeamScope } from './shared.js'

export const oneToOneDashRoutes = Router()

// The 1:1 Prep page (v1.628.0, src/shared/oneToOne.ts). Not behind
// requireDashboardAccess(): that lets any leader of the team in whatever Role
// Management says, and a granted contributor too. oneToOnePageTeamIds() needs
// both the grant and a leader role on the person's own team.
async function ledTeams(req: Parameters<typeof resolveTeamScope>[0]): Promise<string[]> {
  const teamId = typeof req.query['teamId'] === 'string' ? req.query['teamId'] : undefined
  if (!teamId) return []
  return oneToOnePageTeamIds(req.user!.id, (await resolveTeamScope(req, teamId)) ?? [])
}

// GET /api/dashboards/one-to-one/people?teamId= : whom the caller may open.
oneToOneDashRoutes.get('/one-to-one/people', async (req, res) => {
  if (!req.user) { res.status(401).json({ data: null, error: 'errors.unauthorized', meta: {} }); return }
  res.json({ data: await oneToOnePeople(req.user.id, await ledTeams(req)), error: null, meta: {} })
})

// GET /api/dashboards/one-to-one?teamId=&userId=
oneToOneDashRoutes.get('/one-to-one', async (req, res) => {
  if (!req.user) { res.status(401).json({ data: null, error: 'errors.unauthorized', meta: {} }); return }
  const personId = z.uuid().safeParse(req.query['userId'])
  if (!personId.success) { res.status(400).json({ data: null, error: 'errors.validation.invalid_value', meta: {} }); return }
  // One answer for "not on a team you lead" and "no such person".
  const data = await loadOneToOnePage(req.user.id, personId.data, await ledTeams(req))
  if (!data) { res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} }); return }
  res.json({ data, error: null, meta: {} })
})
