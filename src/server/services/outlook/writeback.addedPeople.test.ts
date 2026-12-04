import { describe, it, expect, vi } from 'vitest'

// The worker's database and scheduler are not needed to build an event.
vi.mock('../../db/index.js', () => ({ db: {} }))
vi.mock('../jobs/scheduler.js', () => ({ scheduleJob: vi.fn() }))

const { buildEventInput } = await import('./writeback.js')

type Row = Parameters<typeof buildEventInput>[0]

describe('Outlook write-back and people added on Plan a Demo', () => {
  it('never invites or names someone added in ImpactIQ', () => {
    const row = {
      title: 'Initech demo', descriptionBody: '', meetingOwner: null,
      startDatetime: new Date('2027-01-10T15:00:00.000Z'), endDatetime: new Date('2027-01-10T15:45:00.000Z'),
      attendees: [
        { name: 'Sam Ortiz', email: 'sam@example.com' },
        { name: 'Kim Park', email: 'kim@example.com', addedInImpactIQ: true },
        { name: 'Priya Raman', email: 'priya@initech.example' },
        { name: 'Lee Chen', email: 'lee@initech.example', addedInImpactIQ: true },
      ],
    } as unknown as Row
    const input = buildEventInput(row, 'UTC', ['example.com'])
    expect(input.attendees).toEqual([{ name: 'Sam Ortiz', email: 'sam@example.com' }])
    expect(input.bodyHtml).toContain('Priya Raman')
    expect(input.bodyHtml).not.toContain('Lee Chen')
    expect(input.bodyHtml).not.toContain('Kim Park')
  })
})
