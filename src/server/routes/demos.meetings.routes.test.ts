// Demos, phase 3 (v1.500.0), against pglite: the Outlook meeting a demo is on.
// Picking one of the caller's own meetings, and the calendar block ImpactIQ
// makes for a demo with no meeting. Graph itself is stubbed.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import { eq } from 'drizzle-orm'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../db/testDb.js'
import type { DemoMeetingChoice } from '../../shared/demoMeeting.js'
import type { DemoSummary } from '../../shared/demoRecord.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

const graph = vi.hoisted(() => ({
  create: vi.fn<(userId: string, input: { subject: string; startIso: string; endIso: string }) => Promise<string | null>>(),
  update: vi.fn<(userId: string, eventId: string, input: { subject: string; startIso: string; endIso: string }) => Promise<string | null>>(),
  remove: vi.fn<(userId: string, eventId: string) => Promise<boolean>>(),
  sync: vi.fn<(userId: string) => Promise<{ synced: number } | null>>(),
}))
vi.mock('../services/outlook/client.js', async () => {
  const actual = await vi.importActual<typeof import('../services/outlook/client.js')>('../services/outlook/client.js')
  return { ...actual, createCalendarEvent: graph.create, updateCalendarEvent: graph.update, deleteCalendarEvent: graph.remove }
})
vi.mock('../services/outlook/sync.js', async () => {
  const actual = await vi.importActual<typeof import('../services/outlook/sync.js')>('../services/outlook/sync.js')
  return { ...actual, syncUserCalendar: graph.sync }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let actingAs = ''
const ids = { rep: '', writer: '', peer: '', team: '', vault: '' }
const hour = 3_600_000
const at = (hours: number) => new Date(Math.round(Date.now() / 60_000) * 60_000 + hours * hour)

async function call<T = unknown>(as: string, method: string, path: string, body?: unknown) {
  actingAs = as
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

async function user(name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const [row] = await testDb.insert(schema.users).values({
    oktaId: `okta-${crypto.randomUUID()}`, email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, displayName: name, ...extra,
  }).returning()
  return row!.id
}

async function meeting(userId: string, id: string, startHours: number, minutes: number, extra: Record<string, unknown> = {}) {
  const start = at(startHours)
  await testDb.insert(schema.outlookEvents).values({
    id, userId, subject: `Subject ${id}`, startDatetime: start, endDatetime: new Date(start.getTime() + minutes * 60_000), ...extra,
  })
  return start
}

const plan = (extra: Record<string, unknown> = {}) => ({ teamId: ids.team, title: 'Acme Corp', noDeal: true, productIds: [ids.vault], ...extra })
const demoRow = async (id: string) => (await testDb.select().from(schema.demos).where(eq(schema.demos.id, id)))[0]!

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'Field Team', slug: `field-${crypto.randomUUID()}` }).returning()
  ids.team = team!.id
  ids.rep = await user('Rep One', { outlookEventsLastSyncedAt: new Date() })
  ids.writer = await user('Rep Writer', { outlookEventsLastSyncedAt: new Date(), outlookWritebackEnabled: true })
  ids.peer = await user('Rep Two')
  await testDb.insert(schema.teamMembers).values([ids.rep, ids.writer, ids.peer].map((userId) => ({ teamId: ids.team, userId, role: 'contributor' as const })))
  await testDb.insert(schema.userIntegrations).values({ userId: ids.writer, provider: 'microsoft', accessTokenEncrypted: 'x', refreshTokenEncrypted: 'x' })
  const [product] = await testDb.insert(schema.products).values({ name: 'Acme Vault', demoStatus: 'published' }).returning()
  ids.vault = product!.id
  await testDb.insert(schema.productTeams).values({ productId: ids.vault, teamId: ids.team })

  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string; email: string } }).user = { id: actingAs, email: 'someone@example.com' }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
})

beforeEach(() => {
  graph.create.mockReset().mockResolvedValue('block-1')
  graph.update.mockReset().mockImplementation(async (_u, eventId) => eventId)
  graph.remove.mockReset().mockResolvedValue(true)
  graph.sync.mockReset().mockResolvedValue({ synced: 0 })
})

describe('the meetings a demo can be put on', () => {
  it('lists only the caller’s own upcoming meetings they could demo in', async () => {
    await meeting(ids.rep, 'm-soon', 2, 45)
    await meeting(ids.rep, 'm-private', 26, 30, { sensitivity: 'private' })
    await meeting(ids.rep, 'm-allday', 3, 1440, { isAllDay: true })
    await meeting(ids.rep, 'm-cancelled', 4, 30, { isCancelled: true })
    await meeting(ids.rep, 'm-declined', 5, 30, { responseStatus: 'declined' })
    await meeting(ids.rep, 'm-past', -48, 30)
    await meeting(ids.rep, 'm-far', 24 * 30, 30)
    await meeting(ids.peer, 'm-peer', 2, 30)
    const res = await call<DemoMeetingChoice[]>(ids.rep, 'GET', '/meetings')
    expect(res.status).toBe(200)
    expect(res.json.data.map((m) => m.id)).toEqual(['m-soon', 'm-private'])
    expect(res.json.data[0]).toMatchObject({ subject: 'Subject m-soon', isPrivate: false, minutes: 45, demoId: null })
    // A private meeting's subject is never sent.
    expect(res.json.data[1]).toMatchObject({ subject: null, isPrivate: true })
    expect(res.json.meta).toEqual({ connected: true, canWrite: false })
  })

  it('says when no calendar is connected, and when ImpactIQ may write to it', async () => {
    graph.sync.mockResolvedValue(null)
    const none = await call<DemoMeetingChoice[]>(ids.peer, 'GET', '/meetings')
    expect(none.json.data).toEqual([])
    expect(none.json.meta).toEqual({ connected: false, canWrite: false })
    const writer = await call<DemoMeetingChoice[]>(ids.writer, 'GET', '/meetings')
    expect(writer.json.meta).toEqual({ connected: true, canWrite: true })
  })

  it('still serves the cached meetings when the sync fails', async () => {
    graph.sync.mockRejectedValue(new Error('graph down'))
    const res = await call<DemoMeetingChoice[]>(ids.rep, 'GET', '/meetings')
    expect(res.status).toBe(200)
    expect(res.json.data.map((m) => m.id)).toContain('m-soon')
  })
})

describe('a demo on a picked meeting', () => {
  let demoId = ''

  it('takes the meeting’s own time and length, whatever the form sent', async () => {
    const start = await meeting(ids.rep, 'm-pick', 30, 50)
    const res = await call<DemoSummary>(ids.rep, 'POST', '', plan({ outlookEventId: 'm-pick', meetingMinutes: 15, scheduledStart: at(99).toISOString() }))
    expect(res.status).toBe(201)
    demoId = res.json.data.id
    expect(res.json.data).toMatchObject({ scheduledStart: start.toISOString(), meetingMinutes: 50, meeting: { id: 'm-pick', block: false } })
    expect(graph.create).not.toHaveBeenCalled()
    const list = await call<DemoMeetingChoice[]>(ids.rep, 'GET', '/meetings')
    expect(list.json.data.find((m) => m.id === 'm-pick')?.demoId).toBe(demoId)
  })

  it('never sends the meeting’s id to a teammate', async () => {
    const res = await call<DemoSummary[]>(ids.peer, 'GET', '?scope=team')
    expect(res.json.data.find((d) => d.id === demoId)?.meeting).toEqual({ id: null, block: false })
  })

  it('refuses a meeting that is not the caller’s, and one a demo of theirs is already on', async () => {
    const foreign = await call(ids.rep, 'POST', '', plan({ outlookEventId: 'm-peer' }))
    expect(foreign.status).toBe(400)
    expect(foreign.json.error).toBe('errors.demos.meeting_not_available')
    const cancelled = await call(ids.rep, 'POST', '', plan({ outlookEventId: 'm-cancelled' }))
    expect(cancelled.status).toBe(400)
    const twice = await call(ids.rep, 'POST', '', plan({ outlookEventId: 'm-pick' }))
    expect(twice.status).toBe(409)
    expect(twice.json).toMatchObject({ error: 'errors.demos.meeting_has_demo', meta: { demoId } })
  })

  it('follows the meeting when it moved, and keeps a meeting that left the calendar', async () => {
    const moved = at(40)
    await testDb.update(schema.outlookEvents).set({ startDatetime: moved, endDatetime: new Date(moved.getTime() + 20 * 60_000) }).where(eq(schema.outlookEvents.id, 'm-pick'))
    const res = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { outlookEventId: 'm-pick', title: 'Acme Corp, round two' })
    expect(res.json.data).toMatchObject({ title: 'Acme Corp, round two', scheduledStart: moved.toISOString(), meetingMinutes: 20, meeting: { id: 'm-pick', block: false } })
    await testDb.delete(schema.outlookEvents).where(eq(schema.outlookEvents.id, 'm-pick'))
    const kept = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { outlookEventId: 'm-pick', meetingMinutes: 20, scheduledStart: moved.toISOString() })
    expect(kept.status).toBe(200)
    expect(kept.json.data.meeting).toEqual({ id: 'm-pick', block: false })
  })

  it('moves to another meeting, and comes off the meeting when it is cleared', async () => {
    const start = await meeting(ids.rep, 'm-other', 50, 60)
    const res = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { outlookEventId: 'm-other' })
    expect(res.json.data).toMatchObject({ scheduledStart: start.toISOString(), meetingMinutes: 60, meeting: { id: 'm-other', block: false } })
    const own = at(60).toISOString()
    const cleared = await call<DemoSummary>(ids.rep, 'PATCH', `/${demoId}`, { outlookEventId: null, scheduledStart: own, meetingMinutes: 30 })
    expect(cleared.json.data).toMatchObject({ scheduledStart: own, meetingMinutes: 30, meeting: null })
    expect(graph.remove).not.toHaveBeenCalled()
  })

  it('leaves the picked meeting alone when the demo is deleted', async () => {
    await call(ids.rep, 'PATCH', `/${demoId}`, { outlookEventId: 'm-other' })
    const res = await call(ids.rep, 'DELETE', `/${demoId}`)
    expect(res.status).toBe(200)
    expect(res.json.meta).toEqual({})
    expect(graph.remove).not.toHaveBeenCalled()
  })
})

describe('the calendar block for a demo with no meeting', () => {
  let demoId = ''
  const start = at(72)

  it('makes the block on the owner’s calendar and keeps its id on the demo', async () => {
    const res = await call<DemoSummary>(ids.writer, 'POST', '', plan({ calendarBlock: true, scheduledStart: start.toISOString(), meetingMinutes: 45 }))
    expect(res.status).toBe(201)
    demoId = res.json.data.id
    expect(res.json.meta).toEqual({ calendar: 'created' })
    // The block's id is ImpactIQ's own business: not even the owner is sent it.
    expect(res.json.data.meeting).toEqual({ id: null, block: true })
    expect(graph.create).toHaveBeenCalledTimes(1)
    const [userId, input] = graph.create.mock.calls[0]!
    expect(userId).toBe(ids.writer)
    expect(input).toMatchObject({ subject: 'Acme Corp', startIso: start.toISOString(), endIso: new Date(start.getTime() + 45 * 60_000).toISOString() })
    // Nobody is invited.
    expect(input).not.toHaveProperty('attendees')
    expect(await demoRow(demoId)).toMatchObject({ outlookEventId: 'block-1', outlookBlock: true })
  })

  it('needs a time and a length', async () => {
    const res = await call(ids.writer, 'POST', '', plan({ calendarBlock: true, meetingMinutes: 45 }))
    expect(res.status).toBe(400)
    expect(graph.create).not.toHaveBeenCalled()
  })

  it('moves the block only when the name, time or length changed', async () => {
    const same = await call<DemoSummary>(ids.writer, 'PATCH', `/${demoId}`, { notes: 'Bring the restore story', calendarBlock: true })
    expect(same.json.meta).toEqual({})
    expect(graph.update).not.toHaveBeenCalled()
    const res = await call<DemoSummary>(ids.writer, 'PATCH', `/${demoId}`, { meetingMinutes: 60 })
    expect(res.json.meta).toEqual({ calendar: 'updated' })
    expect(graph.update).toHaveBeenCalledTimes(1)
    expect(graph.update.mock.calls[0]![1]).toBe('block-1')
    expect(graph.update.mock.calls[0]![2]).toMatchObject({ endIso: new Date(start.getTime() + 60 * 60_000).toISOString() })
    expect(graph.create).not.toHaveBeenCalled()
  })

  it('removes the block when it is turned off, and makes one again when turned on', async () => {
    const off = await call<DemoSummary>(ids.writer, 'PATCH', `/${demoId}`, { calendarBlock: false })
    expect(off.json.meta).toEqual({ calendar: 'removed' })
    expect(graph.remove).toHaveBeenCalledWith(ids.writer, 'block-1')
    expect(off.json.data.meeting).toBeNull()
    graph.create.mockResolvedValue('block-2')
    const on = await call<DemoSummary>(ids.writer, 'PATCH', `/${demoId}`, { calendarBlock: true })
    expect(on.json.meta).toEqual({ calendar: 'created' })
    expect(await demoRow(demoId)).toMatchObject({ outlookEventId: 'block-2', outlookBlock: true })
  })

  it('removes the block when the demo loses its time', async () => {
    const res = await call<DemoSummary>(ids.writer, 'PATCH', `/${demoId}`, { scheduledStart: null })
    expect(res.json.meta).toEqual({ calendar: 'removed' })
    expect(await demoRow(demoId)).toMatchObject({ outlookEventId: null, outlookBlock: false })
    graph.create.mockResolvedValue('block-3')
    await call(ids.writer, 'PATCH', `/${demoId}`, { scheduledStart: start.toISOString(), calendarBlock: true })
    expect(await demoRow(demoId)).toMatchObject({ outlookEventId: 'block-3', outlookBlock: true })
  })

  it('replaces the block when a meeting is picked', async () => {
    const meetingStart = await meeting(ids.writer, 'm-writer', 80, 30)
    const res = await call<DemoSummary>(ids.writer, 'PATCH', `/${demoId}`, { outlookEventId: 'm-writer', calendarBlock: false })
    expect(graph.remove).toHaveBeenCalledWith(ids.writer, 'block-3')
    expect(res.json.data).toMatchObject({ scheduledStart: meetingStart.toISOString(), meetingMinutes: 30, meeting: { id: 'm-writer', block: false } })
    expect(await demoRow(demoId)).toMatchObject({ outlookEventId: 'm-writer', outlookBlock: false })
  })

  it('removes the block with the demo', async () => {
    graph.create.mockResolvedValue('block-4')
    const made = await call<DemoSummary>(ids.writer, 'POST', '', plan({ calendarBlock: true, scheduledStart: at(90).toISOString(), meetingMinutes: 30 }))
    const res = await call(ids.writer, 'DELETE', `/${made.json.data.id}`)
    expect(res.json.meta).toEqual({ calendar: 'removed' })
    expect(graph.remove).toHaveBeenCalledWith(ids.writer, 'block-4')
  })

  it('saves the demo and says so when the calendar could not be written', async () => {
    graph.create.mockRejectedValue(new Error('graph down'))
    const failed = await call<DemoSummary>(ids.writer, 'POST', '', plan({ calendarBlock: true, scheduledStart: at(100).toISOString(), meetingMinutes: 30 }))
    expect(failed.status).toBe(201)
    expect(failed.json.meta).toEqual({ calendar: 'failed' })
    expect(failed.json.data.meeting).toBeNull()
    // No write-back turned on: nothing is sent to Outlook at all.
    graph.create.mockReset()
    const off = await call<DemoSummary>(ids.rep, 'POST', '', plan({ calendarBlock: true, scheduledStart: at(101).toISOString(), meetingMinutes: 30 }))
    expect(off.status).toBe(201)
    expect(off.json.meta).toEqual({ calendar: 'reconnect' })
    expect(graph.create).not.toHaveBeenCalled()
  })
})

describe('an activity logged from the demo’s meeting', () => {
  it('takes over the demo, and its calendar event is then left alone', async () => {
    graph.create.mockResolvedValue('block-9')
    const made = await call<DemoSummary>(ids.writer, 'POST', '', plan({ calendarBlock: true, scheduledStart: at(120).toISOString(), meetingMinutes: 30 }))
    const demoId = made.json.data.id
    const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: ids.team, name: 'Demo', sortOrder: 1, isDemoType: true }).returning()
    const activity = async (userId: string) => (await testDb.insert(schema.activities).values({
      userId, teamId: ids.team, activityTypeId: type!.id, title: 'Acme Corp', status: 'draft', outlookEventId: 'block-9',
      startDatetime: at(120), endDatetime: at(120.5), effortHours: '0.5',
    }).returning())[0]!
    const { adoptDemoForActivity } = await import('../services/demos/meetings.js')
    // Someone else's activity on the same event id never takes it.
    await adoptDemoForActivity(await activity(ids.peer))
    expect((await demoRow(demoId)).activityId).toBeNull()
    const own = await activity(ids.writer)
    await adoptDemoForActivity(own)
    expect((await demoRow(demoId)).activityId).toBe(own.id)

    const moved = await call<DemoSummary>(ids.writer, 'PATCH', `/${demoId}`, { meetingMinutes: 60, calendarBlock: false })
    expect(moved.json.meta).toEqual({})
    const gone = await call(ids.writer, 'DELETE', `/${demoId}`)
    expect(gone.json.meta).toEqual({})
    expect(graph.update).not.toHaveBeenCalled()
    expect(graph.remove).not.toHaveBeenCalled()
  })
})

describe('the demo on a suggested meeting', () => {
  it('is the caller\'s own, and says when it is waiting for its review', async () => {
    await meeting(ids.rep, 'past-1', -3, 30)
    await meeting(ids.rep, 'soon-1', 30, 30)
    const past = await call<DemoSummary>(ids.rep, 'POST', '', plan({ outlookEventId: 'past-1' }))
    const soon = await call<DemoSummary>(ids.rep, 'POST', '', plan({ outlookEventId: 'soon-1' }))
    expect(past.status).toBe(201)
    const { demoStateOnMeetings } = await import('../services/demos/meetings.js')
    const mine = await demoStateOnMeetings(ids.rep, ['past-1', 'soon-1', 'none-1'])
    expect(mine.get('past-1')).toEqual({ demoId: past.json.data.id, needsReview: true, reviewed: false })
    expect(mine.get('soon-1')).toEqual({ demoId: soon.json.data.id, needsReview: false, reviewed: false })
    expect(mine.has('none-1')).toBe(false)
    // Someone else never learns of it.
    expect((await demoStateOnMeetings(ids.peer, ['past-1', 'soon-1'])).size).toBe(0)
    expect((await demoStateOnMeetings(ids.rep, [])).size).toBe(0)
  })
})
