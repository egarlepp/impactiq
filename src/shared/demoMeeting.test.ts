import { describe, expect, it } from 'vitest'
import { demoMeetingWindow, groupMeetingsByDay, isDemoMeetingPrefill, isPickableMeeting, meetingMinutesBetween, readMeetingContext, type DemoMeetingChoice } from './demoMeeting.js'
import { MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from './demoPlan.js'

const meeting = (id: string, start: string): DemoMeetingChoice => ({
  id, subject: id, isPrivate: false, start, end: start, minutes: 30, demoId: null, activity: null,
})

describe('isPickableMeeting', () => {
  it('leaves out all-day, cancelled and declined meetings', () => {
    expect(isPickableMeeting({})).toBe(true)
    expect(isPickableMeeting({ responseStatus: 'tentativelyAccepted' })).toBe(true)
    expect(isPickableMeeting({ isAllDay: true })).toBe(false)
    expect(isPickableMeeting({ isCancelled: true })).toBe(false)
    expect(isPickableMeeting({ responseStatus: 'declined' })).toBe(false)
  })
})

describe('meetingMinutesBetween', () => {
  it('gives the length of the meeting', () => {
    expect(meetingMinutesBetween('2026-12-01T15:00:00Z', '2026-12-01T15:45:00Z')).toBe(45)
    expect(meetingMinutesBetween(new Date('2026-12-01T15:00:00Z'), new Date('2026-12-01T16:30:00Z'))).toBe(90)
  })
  it('stays inside what a demo allows', () => {
    expect(meetingMinutesBetween('2026-12-01T15:00:00Z', '2026-12-01T15:01:00Z')).toBe(MIN_MEETING_MINUTES)
    expect(meetingMinutesBetween('2026-12-01T15:00:00Z', '2026-12-03T15:00:00Z')).toBe(MAX_MEETING_MINUTES)
    expect(meetingMinutesBetween('nope', '2026-12-03T15:00:00Z')).toBe(MIN_MEETING_MINUTES)
  })
})

describe('demoMeetingWindow', () => {
  it('starts a little before now and ends two weeks out', () => {
    const now = new Date('2026-12-01T12:00:00Z')
    const { from, to } = demoMeetingWindow(now)
    expect(from.toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(to.toISOString()).toBe('2026-12-15T12:00:00.000Z')
  })
})

describe('groupMeetingsByDay', () => {
  it('groups by day in time order', () => {
    const groups = groupMeetingsByDay(
      [meeting('c', '2026-12-02T09:00:00Z'), meeting('a', '2026-12-01T09:00:00Z'), meeting('b', '2026-12-01T14:00:00Z')],
      (iso) => iso.slice(0, 10),
    )
    expect(groups.map((g) => [g.day, g.meetings.map((m) => m.id)])).toEqual([['2026-12-01', ['a', 'b']], ['2026-12-02', ['c']]])
  })
})

describe('isDemoMeetingPrefill', () => {
  it('accepts a meeting handed over from the Activities page, and nothing else', () => {
    const ok = { id: 'evt-1', title: null, start: '2026-12-01T09:00:00Z', end: '2026-12-01T09:30:00Z' }
    expect(isDemoMeetingPrefill(ok)).toBe(true)
    expect(isDemoMeetingPrefill({ ...ok, title: 'Acme Corp' })).toBe(true)
    expect(isDemoMeetingPrefill({ ...ok, id: '' })).toBe(false)
    expect(isDemoMeetingPrefill({ ...ok, start: 'soon' })).toBe(false)
    expect(isDemoMeetingPrefill({ ...ok, title: 3 })).toBe(false)
    expect(isDemoMeetingPrefill(null)).toBe(false)
    expect(isDemoMeetingPrefill('evt-1')).toBe(false)
  })
})

describe('readMeetingContext', () => {
  it('keeps a well-formed card and drops what is off', () => {
    expect(readMeetingContext({
      typeName: ' Demo ', typeColor: '#4f46e5', meetingOwner: 'Sam Ortiz',
      attendees: [{ name: 'Priya Raman', email: 'priya@initech.example' }, { email: 'tom@initech.example' }, { name: '' }, 'junk'],
      crm: { type: 'Opportunity', id: 'OPP-1', name: 'Initech expansion', accountName: 'Initech', accountId: 'ACC-1' },
    })).toEqual({
      typeName: 'Demo', typeColor: '#4f46e5', meetingOwner: 'Sam Ortiz',
      attendees: [{ name: 'Priya Raman', email: 'priya@initech.example' }, { name: 'tom@initech.example', email: 'tom@initech.example' }],
      crm: { type: 'Opportunity', id: 'OPP-1', name: 'Initech expansion', accountName: 'Initech', accountId: 'ACC-1' },
    })
    const odd = readMeetingContext({ typeColor: 'red;background:url(x)', crm: { type: 'Campaign', id: 'C-1', name: 'Spring' }, attendees: 'x' })
    expect(odd).toEqual({ typeName: null, typeColor: null, meetingOwner: null, attendees: [], crm: null })
    expect(readMeetingContext(null)).toBeNull()
  })
})
