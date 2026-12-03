// Granola's documented answers (docs.granola.ai) turned into index rows and
// transcript monologues. Pure: nothing here calls Granola or the database.
import { describe, it, expect } from 'vitest'
import { GRANOLA_SPEAKER_ME, GRANOLA_SPEAKER_THEM } from '../../../shared/granola.js'
import { pickGranolaNotePage, toGranolaCallRow } from './notes.js'
import { granolaSpeakerParties, pickGranolaTranscriptPage, toMonologues } from './transcripts.js'

const NOTE = {
  id: 'not_1d3tmYTlCICgjy',
  object: 'note',
  title: 'Acme demo',
  owner: { name: 'Dana Reyes', email: 'Dana@Example.com' },
  created_at: '2026-10-28T15:02:00Z',
  updated_at: '2026-10-28T16:10:00Z',
  web_url: 'https://notes.granola.ai/d/abc',
  calendar_event: {
    event_title: 'Acme demo',
    organiser: 'dana@example.com',
    calendar_event_id: 'evt-1',
    scheduled_start_time: '2026-10-28T15:00:00Z',
    scheduled_end_time: '2026-10-28T15:45:00Z',
    invitees: [{ email: 'lee@acme.example' }, { email: 'dana@example.com' }],
  },
  attendees: [{ name: 'Lee Park', email: 'lee@acme.example' }],
}

describe('toGranolaCallRow', () => {
  it('places a note at its meeting time, with the owner and attendees as parties', () => {
    const row = toGranolaCallRow(NOTE)!
    expect(row.id).toBe('granola-not_1d3tmYTlCICgjy')
    expect(row.startedAt.toISOString()).toBe('2026-10-28T15:00:00.000Z')
    expect(row.durationS).toBe(45 * 60)
    expect(row.calendarEventId).toBe('evt-1')
    expect(row.primaryUserId).toBe('dana@example.com')
    expect(row.partyEmails).toEqual(['dana@example.com', 'lee@acme.example'])
    expect(row.parties.map((p) => p.name)).toEqual(['Dana Reyes', 'Lee Park'])
    expect(row.url).toBe('https://notes.granola.ai/d/abc')
  })

  it('falls back to the time the note was made when there is no calendar event', () => {
    const row = toGranolaCallRow({ ...NOTE, calendar_event: null })!
    expect(row.startedAt.toISOString()).toBe('2026-10-28T15:02:00.000Z')
    expect(row.durationS).toBeNull()
    expect(row.calendarEventId).toBeNull()
  })

  it('refuses a note without a usable id, and drops a link that is not https', () => {
    expect(toGranolaCallRow({ ...NOTE, id: 'not_1d3tmYTlCICgjy/../x' })).toBeNull()
    expect(toGranolaCallRow({ ...NOTE, id: undefined })).toBeNull()
    expect(toGranolaCallRow({ ...NOTE, web_url: 'javascript:alert(1)' })!.url).toBeNull()
  })
})

describe('pickGranolaNotePage', () => {
  it('reads ids, deletions and the next cursor', () => {
    const page = pickGranolaNotePage({
      notes: [
        { id: 'not_1d3tmYTlCICgjy', updated_at: '2026-10-28T16:10:00Z', deleted_at: null },
        { id: 'not_2d3tmYTlCICgjy', updated_at: '2026-10-28T16:10:00Z', deleted_at: '2026-10-29T00:00:00Z' },
        { id: 'bad' },
      ],
      hasMore: true,
      cursor: 'next-1',
    })
    expect(page.notes.map((n) => [n.noteId, n.deleted])).toEqual([['not_1d3tmYTlCICgjy', false], ['not_2d3tmYTlCICgjy', true]])
    expect(page.cursor).toBe('next-1')
    expect(pickGranolaNotePage({ notes: [], hasMore: false, cursor: 'x' }).cursor).toBeNull()
    expect(pickGranolaNotePage(null)).toEqual({ notes: [], cursor: null })
  })
})

describe('Granola transcripts', () => {
  const page = pickGranolaTranscriptPage({
    transcript: [
      { speaker: { source: 'microphone', attribution: 'me' }, text: 'Welcome.', start_time: '2026-10-28T15:00:10Z', end_time: '2026-10-28T15:00:12Z' },
      { speaker: { source: 'microphone', attribution: 'me' }, text: 'Shall we start?', start_time: '2026-10-28T15:00:13Z', end_time: '2026-10-28T15:00:15Z' },
      { speaker: { source: 'speaker', name: 'Lee Park' }, text: 'Yes.', start_time: '2026-10-28T15:00:20Z', end_time: '2026-10-28T15:00:21Z' },
      { speaker: { source: 'speaker', diarization_label: 'Speaker B' }, text: 'Go ahead.', start_time: '2026-10-28T15:00:25Z', end_time: '2026-10-28T15:00:26Z' },
      { speaker: { source: 'speaker', attribution: 'them' }, text: 'Sure.', start_time: 'nope', end_time: 'nope' },
      { speaker: { source: 'speaker' }, text: '   ' },
    ],
    hasMore: false,
    cursor: null,
  })
  const monologues = toMonologues(page.lines)

  it('groups lines by speaker with offsets from the first line', () => {
    expect(monologues.map((m) => m.speakerId)).toEqual([GRANOLA_SPEAKER_ME, 'Lee Park', 'Speaker B', GRANOLA_SPEAKER_THEM])
    expect(monologues[0]!.sentences).toEqual([{ start: 0, text: 'Welcome.' }, { start: 3000, text: 'Shall we start?' }])
    expect(monologues[1]!.sentences[0]!.start).toBe(10_000)
    // A line with no readable time keeps the previous offset.
    expect(monologues[3]!.sentences[0]!.start).toBe(15_000)
  })

  it('names speakers from the note: the recorder, a matching attendee, or the label itself', () => {
    const row = toGranolaCallRow(NOTE)!
    const parties = granolaSpeakerParties(row.parties, monologues, row.primaryUserId)
    const bySpeaker = new Map(parties.filter((p) => p.speakerId).map((p) => [p.speakerId, p.name]))
    expect(bySpeaker.get(GRANOLA_SPEAKER_ME)).toBe('Dana Reyes')
    expect(bySpeaker.get('Lee Park')).toBe('Lee Park')
    expect(bySpeaker.get('Speaker B')).toBe('Speaker B')
    expect(bySpeaker.has(GRANOLA_SPEAKER_THEM)).toBe(false)
    // The index row's own parties are not changed.
    expect(row.parties.every((p) => p.speakerId === null)).toBe(true)
  })
})
