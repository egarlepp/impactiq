import { and, asc, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activityTypeTeams, teamActivityTypeSubtypes, teamActivityTypes, teams } from '../../../../drizzle/schema.js'
import type { DemoSubtypeOption } from '../../../shared/demoRecord.js'

// The Subtype of a demo (docs/demos.md): one of the Subtypes of the team's
// demo types (team_activity_types.is_demo_type), the same rows the Log
// Activity form offers for a Demo activity. Nothing is offered while the team
// has Subtypes turned off (teams.subtypes_enabled), the same as on that form.

/** The Subtypes a team's demos can have, in the order Admin → Activity Types lists them. */
export async function demoSubtypesForTeam(teamId: string): Promise<DemoSubtypeOption[]> {
  const [team] = await db.select({ enabled: teams.subtypesEnabled }).from(teams).where(eq(teams.id, teamId)).limit(1)
  if (!team?.enabled) return []
  return db.select({
    id: teamActivityTypeSubtypes.id, name: teamActivityTypeSubtypes.name,
    typeId: teamActivityTypes.id, typeName: teamActivityTypes.name,
  }).from(teamActivityTypeSubtypes)
    .innerJoin(teamActivityTypes, eq(teamActivityTypes.id, teamActivityTypeSubtypes.teamActivityTypeId))
    .innerJoin(activityTypeTeams, and(eq(activityTypeTeams.activityTypeId, teamActivityTypes.id), eq(activityTypeTeams.teamId, teamId)))
    .where(and(eq(teamActivityTypes.isActive, true), eq(teamActivityTypes.isDemoType, true)))
    .orderBy(asc(teamActivityTypes.sortOrder), asc(teamActivityTypes.name), asc(teamActivityTypeSubtypes.sortOrder), asc(teamActivityTypeSubtypes.createdAt))
}

/**
 * The Subtype to keep on a demo of that team: null for "none", 'missing' when
 * the id is not one of the team's demo Subtypes.
 */
export async function demoSubtypeFor(teamId: string, subtypeId: string | null): Promise<{ id: string; name: string } | null | 'missing'> {
  if (!subtypeId) return null
  const found = (await demoSubtypesForTeam(teamId)).find((s) => s.id === subtypeId)
  return found ? { id: found.id, name: found.name } : 'missing'
}
