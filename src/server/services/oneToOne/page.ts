import { addDays, format, startOfWeek, subDays, subWeeks } from 'date-fns'
import { and, asc, desc, eq, gte, inArray, isNull, lte, max, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, demos, teamActivityTypes, teamMembers, userPtoDays, users } from '../../../../drizzle/schema.js'
import { excludedHoursByUserWeek } from '../../routes/dashboards/shared.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'
import { FOLLOW_THROUGH_LOOKBACK_DAYS, type FollowThroughItem } from '../../../shared/demoFollowThrough.js'
import {
  ONE_TO_ONE_DASHBOARD_KEY, ONE_TO_ONE_PAGE_WEEKS, TIME_OFF_AHEAD_DAYS, quietDaysOf,
  type OneToOneDeal, type OneToOneDemos, type OneToOnePageData, type OneToOnePerson,
} from '../../../shared/oneToOne.js'
import { stageOutcomeOf } from '../../../shared/stageOutcomes.js'
import { hasPageGrant } from '../auth/pageGrant.js'
import { resolveCapacityOne } from '../capacity/resolver.js'
import { getStageOutcomeMap } from '../crm/stageOutcomes.js'
import { isDemosEnabled } from '../demos/settings.js'
import { loadOneToOnePrep, prepTeamIds } from '../skills/oneToOne.js'

// The 1:1 Prep page (v1.628.0, src/shared/oneToOne.ts). It is about one
// person, so it goes by who leads that person's own team, never by
// can-see-all-teams, and nobody opens their own. Everything is read from
// Postgres: submitted activities only, no CRM, calendar or AI call.

const LEADER_ROLES = ['leader', 'team_admin', 'admin'] as const

/** The teams in scope whose people the caller may open; none without the Role Management grant. */
export async function oneToOnePageTeamIds(callerId: string, teamIds: readonly string[]): Promise<string[]> {
  if (teamIds.length === 0 || !(await hasPageGrant(callerId, ONE_TO_ONE_DASHBOARD_KEY))) return []
  const [caller] = await db.select({ isAppAdmin: users.isAppAdmin }).from(users).where(eq(users.id, callerId)).limit(1)
  if (caller?.isAppAdmin) return [...teamIds]
  const led = await db.select({ teamId: teamMembers.teamId }).from(teamMembers)
    .where(and(eq(teamMembers.userId, callerId), inArray(teamMembers.teamId, [...teamIds]), inArray(teamMembers.role, [...LEADER_ROLES])))
  return led.map((r) => r.teamId)
}

export async function oneToOnePeople(callerId: string, teamIds: readonly string[]): Promise<OneToOnePerson[]> {
  if (teamIds.length === 0) return []
  return db.selectDistinct({ id: users.id, name: users.displayName })
    .from(teamMembers)
    .innerJoin(users, eq(users.id, teamMembers.userId))
    .where(and(inArray(teamMembers.teamId, [...teamIds]), ne(users.id, callerId), isNull(users.disabledAt)))
    .orderBy(asc(users.displayName))
}

const round1 = (n: number): number => Math.round(n * 10) / 10
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null)

/** Null when the person is on none of the teams the caller may open, or is the caller. */
export async function loadOneToOnePage(callerId: string, personId: string, ledTeamIds: readonly string[], now = new Date()): Promise<OneToOnePageData | null> {
  if (personId === callerId || ledTeamIds.length === 0) return null
  const memberships = await db.select({ teamId: teamMembers.teamId, name: users.displayName, defaultTeamId: users.defaultTeamId })
    .from(teamMembers)
    .innerJoin(users, eq(users.id, teamMembers.userId))
    .where(and(eq(teamMembers.userId, personId), inArray(teamMembers.teamId, [...ledTeamIds]), isNull(users.disabledAt)))
    .orderBy(asc(teamMembers.teamId))
  const first = memberships[0]
  if (!first) return null
  const teamIds = memberships.map((m) => m.teamId)
  const targetTeam = teamIds.find((id) => id === first.defaultTeamId) ?? first.teamId

  const [workload, timeOff, deals, demoPart, skills] = await Promise.all([
    loadWorkload(personId, teamIds, targetTeam, now),
    loadTimeOff(personId, now),
    loadDeals(personId, teamIds, now),
    loadDemos(personId, teamIds, now),
    loadSkills(callerId, personId, teamIds),
  ])
  return { person: { id: personId, name: first.name }, ...workload, timeOff, deals, demos: demoPart, skills }
}

const mine = (personId: string, teamIds: string[]) => [
  eq(activities.userId, personId),
  inArray(activities.teamId, teamIds),
  eq(activities.status, 'submitted'),
  eq(activities.isArchived, false),
]

async function loadWorkload(personId: string, teamIds: string[], targetTeam: string, now: Date): Promise<Pick<OneToOnePageData, 'weeks' | 'types'>> {
  const thisWeek = startOfWeek(now, { weekStartsOn: 1 })
  const from = subWeeks(thisWeek, ONE_TO_ONE_PAGE_WEEKS - 1)
  const to = addDays(thisWeek, 7)
  const week = sql<string>`to_char(date_trunc('week', ${activities.startDatetime}), 'YYYY-MM-DD')`
  const rows = await db.select({
    week, name: teamActivityTypes.name, color: teamActivityTypes.color, icon: teamActivityTypes.icon,
    hours: sql<string>`sum(${activities.effortHours})`,
  })
    .from(activities)
    .innerJoin(teamActivityTypes, eq(teamActivityTypes.id, activities.activityTypeId))
    .where(and(...mine(personId, teamIds), gte(activities.startDatetime, from), lte(activities.startDatetime, to)))
    .groupBy(week, teamActivityTypes.name, teamActivityTypes.color, teamActivityTypes.icon)
  const types = rows.map((r) => ({ ...r, hours: Number(r.hours ?? 0) }))
  const hoursOf = new Map<string, number>()
  for (const r of types) hoursOf.set(r.week, (hoursOf.get(r.week) ?? 0) + r.hours)

  const { hours: weekly } = await resolveCapacityOne(personId, targetTeam, thisWeek)
  const { total: off } = await excludedHoursByUserWeek([personId], from, to)
  const weeks = Array.from({ length: ONE_TO_ONE_PAGE_WEEKS }, (_, i) => {
    const key = format(addDays(from, i * 7), 'yyyy-MM-dd')
    return { week: key, hours: round1(hoursOf.get(key) ?? 0), target: round1(Math.max(0, weekly - (off[personId]?.[key] ?? 0))) }
  })
  return { weeks, types }
}

async function loadTimeOff(personId: string, now: Date): Promise<string[]> {
  const rows = await db.select({ date: userPtoDays.date }).from(userPtoDays)
    .where(and(
      eq(userPtoDays.userId, personId),
      gte(userPtoDays.date, format(now, 'yyyy-MM-dd')),
      lte(userPtoDays.date, format(addDays(now, TIME_OFF_AHEAD_DAYS), 'yyyy-MM-dd')),
    ))
    .orderBy(asc(userPtoDays.date))
  return rows.map((r) => r.date)
}

/** The open deals this person logged on; a deal is quiet only when nobody on the team has touched it. */
async function loadDeals(personId: string, teamIds: string[], now: Date): Promise<OneToOneDeal[]> {
  const rows = await db.select({
    id: activities.crmWhatId, name: activities.crmWhatName, account: activities.crmAccountName, stage: activities.salesStage,
    isClosed: activities.crmIsClosed, isWon: activities.crmIsWon, hours: activities.effortHours, at: activities.startDatetime,
  })
    .from(activities)
    .where(and(
      ...mine(personId, teamIds),
      eq(activities.crmWhatType, 'Opportunity'),
      eq(activities.crmWhatDeleted, false),
      gte(activities.startDatetime, subWeeks(now, ONE_TO_ONE_PAGE_WEEKS)),
    ))
    .orderBy(desc(activities.startDatetime))
  // Newest first, so a deal takes the name and stage of its latest activity.
  const byDeal = new Map<string, { row: (typeof rows)[number]; hours: number }>()
  for (const row of rows) {
    if (!row.id) continue
    const cur = byDeal.get(row.id)
    if (cur) cur.hours += Number(row.hours)
    else byDeal.set(row.id, { row, hours: Number(row.hours) })
  }
  const map = await getStageOutcomeMap()
  const open = [...byDeal].filter(([, { row }]) => stageOutcomeOf({ stage: row.stage, isClosed: row.isClosed, isWon: row.isWon }, map) === 'pipeline')
  if (open.length === 0) return []
  const touched = await db.select({ id: activities.crmWhatId, last: max(activities.startDatetime) }).from(activities)
    .where(and(
      inArray(activities.teamId, teamIds), eq(activities.status, 'submitted'), eq(activities.isArchived, false),
      inArray(activities.crmWhatId, open.map(([id]) => id)),
    ))
    .groupBy(activities.crmWhatId)
  const lastTouch = new Map(touched.map((t) => [t.id, t.last]))
  return open
    .map(([id, { row, hours }]) => ({
      name: row.name ?? '—', account: row.account, stage: row.stage, hours: round1(hours),
      lastActivity: row.at.toISOString(), quietDays: quietDaysOf(lastTouch.get(id) ?? row.at, now),
    }))
    .sort((a, b) => (b.quietDays ?? -1) - (a.quietDays ?? -1) || b.lastActivity.localeCompare(a.lastActivity))
}

/** What is still open after this person's demos, by the rules of Demo Follow-Through, and their next one. */
async function loadDemos(personId: string, teamIds: string[], now: Date): Promise<OneToOneDemos | null> {
  if (!(await isDemosEnabled())) return null
  const since = subDays(now, FOLLOW_THROUGH_LOOKBACK_DAYS)
  const rows = await db.select({
    id: demos.id, title: demos.title, status: demos.status, scheduledStart: demos.scheduledStart, meetingMinutes: demos.meetingMinutes,
    runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt, followUps: demos.followUps,
  })
    .from(demos)
    .where(and(
      eq(demos.userId, personId), inArray(demos.teamId, teamIds), ne(demos.status, 'abandoned'),
      sql`coalesce(${demos.runStartedAt}, ${demos.scheduledStart}, ${demos.createdAt}) >= ${since.toISOString()}::timestamptz`,
    ))
  const items: FollowThroughItem[] = []
  const followUps = { total: 0, done: 0 }
  for (const r of rows) {
    const base = { demoId: r.id, demoTitle: r.title, demoAt: iso(r.runStartedAt ?? r.scheduledStart), ownerName: null, isOwner: false }
    for (const f of r.followUps ?? []) {
      followUps.total += 1
      if (f.done) followUps.done += 1
      else items.push({ ...base, kind: 'follow_up', text: f.text, icon: f.icon ?? null, iconColor: f.iconColor ?? null, due: f.due ?? null })
    }
    const timed = { status: r.status, scheduledStart: iso(r.scheduledStart), meetingMinutes: r.meetingMinutes, runStartedAt: iso(r.runStartedAt), runEndedAt: iso(r.runEndedAt) }
    if (demoNeedsReview(timed, now)) items.push({ ...base, kind: 'needs_review', text: null, icon: null, iconColor: null, due: null })
  }
  const next = rows
    .filter((r) => r.scheduledStart && r.scheduledStart > now && !r.runStartedAt && r.status !== 'completed')
    .sort((a, b) => a.scheduledStart!.getTime() - b.scheduledStart!.getTime())[0]
  return { items, followUps, next: next ? { demoId: next.id, title: next.title, at: next.scheduledStart!.toISOString() } : null }
}

/** The same content as the 1:1 Prep drawer, under the same two grants (services/skills/oneToOne.ts). */
async function loadSkills(callerId: string, personId: string, teamIds: string[]): Promise<OneToOnePageData['skills']> {
  const scoreTeams = await prepTeamIds(callerId, teamIds)
  return scoreTeams.length === 0 ? null : { prep: await loadOneToOnePrep(callerId, personId, scoreTeams) }
}
