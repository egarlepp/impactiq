import { and, asc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, demos, outlookEvents, teamActivityTypes, userIntegrations, users } from '../../../../drizzle/schema.js'
import { demoCalendarFor, isDemoCalendarUser } from '../demo/generator.js'
import { OutlookScopeError, createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from '../outlook/client.js'
import { syncUserCalendar } from '../outlook/sync.js'
import { logSafe } from '../../lib/logSafe.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'
import {
  DEMO_MEETING_CHOICES_MAX, isPickableMeeting, meetingMinutesBetween, type DemoCalendarResult, type DemoMeetingActivity, type DemoMeetingChoice, type DemoMeetingMeta,
} from '../../../shared/demoMeeting.js'

// The Outlook side of a demo (docs/demos.md, phase 3): the caller's own
// meetings to pick from, and the calendar block ImpactIQ makes for a demo that
// has no meeting. Only ever the caller's own calendar. A block invites nobody.
// Sample data's calendar is read like a real one and never written to.

/** A meeting as the server holds it. The subject stays here; a private one is never sent on. */
export interface DemoMeeting {
  id: string
  subject: string
  isPrivate: boolean
  start: Date
  end: Date
}

const isPrivate = (sensitivity: string | null | undefined): boolean => sensitivity === 'private' || sensitivity === 'confidential'

async function sampleMeetings(userId: string, from: Date, to: Date): Promise<DemoMeeting[]> {
  const events = (await demoCalendarFor(userId, from.toISOString(), to.toISOString())) ?? []
  return events.filter((e) => isPickableMeeting(e)).map((e) => ({
    id: e.id, subject: e.subject, isPrivate: isPrivate(e.sensitivity), start: new Date(e.start), end: new Date(e.end),
  }))
}

/**
 * The caller's own meetings in a window, earliest first. A real calendar is
 * read from the local cache after the usual throttled sync; a failed sync
 * still serves what the cache holds.
 */
export async function listDemoMeetings(userId: string, from: Date, to: Date): Promise<{ connected: boolean; meetings: DemoMeeting[] }> {
  if (await isDemoCalendarUser(userId)) {
    const meetings = (await sampleMeetings(userId, from, to)).filter((m) => m.start >= from && m.start <= to)
    return { connected: true, meetings: meetings.sort((a, b) => a.start.getTime() - b.start.getTime()).slice(0, DEMO_MEETING_CHOICES_MAX) }
  }
  const [user] = await db.select({ last: users.outlookEventsLastSyncedAt }).from(users).where(eq(users.id, userId)).limit(1)
  let connected = !!user?.last
  try {
    if ((await syncUserCalendar(userId)) !== null) connected = true
  } catch (err) {
    console.error('[demos] calendar sync failed for', logSafe(userId), err)
  }
  if (!connected) return { connected: false, meetings: [] }
  const rows = await db.select({
    id: outlookEvents.id, subject: outlookEvents.subject, start: outlookEvents.startDatetime, end: outlookEvents.endDatetime,
    isAllDay: outlookEvents.isAllDay, isCancelled: outlookEvents.isCancelled, responseStatus: outlookEvents.responseStatus,
    sensitivity: outlookEvents.sensitivity,
  }).from(outlookEvents)
    .where(and(eq(outlookEvents.userId, userId), gte(outlookEvents.startDatetime, from), lte(outlookEvents.startDatetime, to)))
    .orderBy(asc(outlookEvents.startDatetime))
  const meetings = rows.filter((r) => isPickableMeeting(r)).slice(0, DEMO_MEETING_CHOICES_MAX).map((r) => ({
    id: r.id, subject: r.subject ?? '', isPrivate: isPrivate(r.sensitivity), start: r.start, end: r.end,
  }))
  return { connected: true, meetings }
}

/**
 * One of the caller's own meetings by id, or null. Sample data's calendar is
 * generated per window, so it is looked up around the time the form sent.
 */
export async function findDemoMeeting(userId: string, eventId: string, around: Date | null): Promise<DemoMeeting | null> {
  if (await isDemoCalendarUser(userId)) {
    if (!around) return null
    const day = 86_400_000
    const found = (await sampleMeetings(userId, new Date(around.getTime() - day), new Date(around.getTime() + day))).find((m) => m.id === eventId)
    return found ?? null
  }
  const [row] = await db.select({
    id: outlookEvents.id, subject: outlookEvents.subject, start: outlookEvents.startDatetime, end: outlookEvents.endDatetime,
    isAllDay: outlookEvents.isAllDay, isCancelled: outlookEvents.isCancelled, responseStatus: outlookEvents.responseStatus,
    sensitivity: outlookEvents.sensitivity,
  }).from(outlookEvents).where(and(eq(outlookEvents.id, eventId), eq(outlookEvents.userId, userId))).limit(1)
  if (!row || !isPickableMeeting(row)) return null
  return { id: row.id, subject: row.subject ?? '', isPrivate: isPrivate(row.sensitivity), start: row.start, end: row.end }
}

/** The caller's demos that already sit on these meetings, by meeting id. */
export async function demosOnMeetings(userId: string, eventIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (eventIds.length === 0) return out
  const rows = await db.select({ id: demos.id, eventId: demos.outlookEventId }).from(demos)
    .where(and(eq(demos.userId, userId), inArray(demos.outlookEventId, [...eventIds])))
  for (const r of rows) if (r.eventId) out.set(r.eventId, r.id)
  return out
}

/** The caller's demo on each of these meetings, with whether it is waiting for its review. */
export async function demoStateOnMeetings(userId: string, eventIds: readonly string[], now: Date = new Date()): Promise<Map<string, { demoId: string; needsReview: boolean; reviewed: boolean }>> {
  const out = new Map<string, { demoId: string; needsReview: boolean; reviewed: boolean }>()
  if (eventIds.length === 0) return out
  const rows = await db.select({
    id: demos.id, eventId: demos.outlookEventId, status: demos.status, scheduledStart: demos.scheduledStart, meetingMinutes: demos.meetingMinutes,
    runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt,
  }).from(demos).where(and(eq(demos.userId, userId), inArray(demos.outlookEventId, [...eventIds])))
  for (const r of rows) {
    if (!r.eventId) continue
    out.set(r.eventId, {
      demoId: r.id,
      reviewed: r.status === 'completed' || r.status === 'abandoned',
      needsReview: demoNeedsReview({ status: r.status, scheduledStart: r.scheduledStart ? r.scheduledStart.toISOString() : null, meetingMinutes: r.meetingMinutes, runStartedAt: r.runStartedAt?.toISOString() ?? null, runEndedAt: r.runEndedAt?.toISOString() ?? null }, now),
    })
  }
  return out
}

/**
 * v1.576.0: the caller's own activities logged from these meetings (or written back as them), with their type and
 * any demo already planned from them, by meeting id. Archived activities are left out.
 */
export async function activitiesOnMeetings(userId: string, eventIds: readonly string[]): Promise<Map<string, DemoMeetingActivity>> {
  const out = new Map<string, DemoMeetingActivity>()
  if (eventIds.length === 0) return out
  const ids = [...eventIds]
  const rows = await db.select({
    id: activities.id, eventId: activities.outlookEventId, writebackId: activities.outlookWritebackEventId,
    typeName: teamActivityTypes.name, typeColor: teamActivityTypes.color, typeIcon: teamActivityTypes.icon, isDemoType: teamActivityTypes.isDemoType,
    demoId: demos.id,
  }).from(activities)
    .leftJoin(teamActivityTypes, eq(teamActivityTypes.id, activities.activityTypeId))
    .leftJoin(demos, eq(demos.activityId, activities.id))
    .where(and(eq(activities.userId, userId), eq(activities.isArchived, false), or(inArray(activities.outlookEventId, ids), inArray(activities.outlookWritebackEventId, ids))))
  for (const r of rows) {
    const value: DemoMeetingActivity = { id: r.id, typeName: r.typeName, typeColor: r.typeColor, typeIcon: r.typeIcon, isDemoType: !!r.isDemoType, demoId: r.demoId }
    for (const key of [r.eventId, r.writebackId]) if (key && !out.has(key)) out.set(key, value)
  }
  return out
}

/** A meeting as the form gets it: a private meeting's subject is never sent. */
export function meetingChoice(m: DemoMeeting, demoId: string | null, activity: DemoMeetingActivity | null = null): DemoMeetingChoice {
  return {
    id: m.id,
    subject: m.isPrivate ? null : m.subject,
    isPrivate: m.isPrivate,
    start: m.start.toISOString(),
    end: m.end.toISOString(),
    minutes: meetingMinutesBetween(m.start, m.end),
    demoId,
    activity,
  }
}

/**
 * Whether ImpactIQ may add events to the caller's calendar: a connected
 * Microsoft account with Outlook write-back turned on in My Settings. Never
 * for sample data's calendar, which is not a real one.
 */
export async function demoCalendarMeta(userId: string, connected: boolean): Promise<DemoMeetingMeta> {
  if (await isDemoCalendarUser(userId)) return { connected, canWrite: false }
  const [[user], [integration]] = await Promise.all([
    db.select({ enabled: users.outlookWritebackEnabled }).from(users).where(eq(users.id, userId)).limit(1),
    db.select({ id: userIntegrations.id }).from(userIntegrations)
      .where(and(eq(userIntegrations.userId, userId), eq(userIntegrations.provider, 'microsoft'))).limit(1),
  ])
  return { connected: connected || !!integration, canWrite: !!user?.enabled && !!integration }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Makes the demo's calendar block, or moves the one it has. Returns the event
 * id to keep on the demo (null when there is none) and what happened. Never
 * throws: a demo saves whether or not the calendar could be written.
 */
export async function saveDemoCalendarBlock(input: {
  userId: string
  title: string
  start: Date
  minutes: number
  /** The block the demo already has, if any. */
  eventId: string | null
}): Promise<{ eventId: string | null; result: DemoCalendarResult }> {
  const end = new Date(input.start.getTime() + input.minutes * 60_000)
  try {
    const [user] = await db.select({ timezone: users.timezone }).from(users).where(eq(users.id, input.userId)).limit(1)
    const event = {
      subject: input.title,
      bodyHtml: `<p>${esc(input.title)}</p><p style="color:#888;font-size:12px">Demo planned in ImpactIQ.</p>`,
      startIso: input.start.toISOString(),
      endIso: end.toISOString(),
      timeZone: user?.timezone ?? 'UTC',
    }
    const eventId = input.eventId
      ? await updateCalendarEvent(input.userId, input.eventId, event)
      : await createCalendarEvent(input.userId, event)
    if (eventId === null) return { eventId: input.eventId, result: 'reconnect' }
    // Straight into the local cache, so the block is on the ImpactIQ calendar before the next sync.
    await db.insert(outlookEvents).values({
      id: eventId, userId: input.userId, subject: input.title, isAllDay: false, startDatetime: input.start, endDatetime: end, fetchedAt: new Date(),
    }).onConflictDoUpdate({
      target: outlookEvents.id,
      set: { subject: input.title, startDatetime: input.start, endDatetime: end, fetchedAt: new Date() },
    })
    return { eventId, result: input.eventId ? 'updated' : 'created' }
  } catch (err) {
    if (err instanceof OutlookScopeError) return { eventId: input.eventId, result: 'reconnect' }
    console.error('[demos] calendar block write failed for', logSafe(input.userId), err)
    return { eventId: input.eventId, result: 'failed' }
  }
}

/** Removes a block ImpactIQ made. Best effort: true when it is gone from the calendar. */
export async function removeDemoCalendarBlock(userId: string, eventId: string): Promise<boolean> {
  try {
    const gone = await deleteCalendarEvent(userId, eventId)
    if (gone) await db.delete(outlookEvents).where(and(eq(outlookEvents.id, eventId), eq(outlookEvents.userId, userId)))
    return gone
  } catch (err) {
    console.error('[demos] calendar block delete failed for', logSafe(userId), err)
    return false
  }
}

/**
 * A demo its owner planned on an Outlook meeting becomes the demo of the
 * activity they then log from that meeting, so the activity's demo button
 * opens it. Same owner and team only. Never throws: logging an activity must
 * not fail over a demo.
 */
export async function adoptDemoForActivity(activity: { id: string; userId: string; teamId: string; outlookEventId: string | null }): Promise<void> {
  if (!activity.outlookEventId) return
  try {
    const [demo] = await db.select({ id: demos.id }).from(demos)
      .where(and(
        eq(demos.userId, activity.userId), eq(demos.teamId, activity.teamId),
        eq(demos.outlookEventId, activity.outlookEventId), isNull(demos.activityId),
      )).orderBy(asc(demos.createdAt)).limit(1)
    if (demo) await db.update(demos).set({ activityId: activity.id }).where(and(eq(demos.id, demo.id), isNull(demos.activityId)))
  } catch (err) {
    console.error('[demos] linking a demo to its activity failed for', logSafe(activity.id), err)
  }
}
