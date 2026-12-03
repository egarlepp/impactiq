import { describe, expect, it } from 'vitest'
import { TEAMS_CALL_ID_RX } from '../../../shared/transcriptProvider.js'
import { teamsAccessOf } from './client.js'
import { eventParties, parseSourceRef, parseTeamsVtt, pickMeetingId, pickTranscriptRefs, teamsCallId, transcriptsOfOccurrence } from './transcripts.js'

function token(payload: Record<string, unknown>): string {
  return `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`
}

describe('Teams transcript text', () => {
  it('turns WebVTT cues into runs by speaker with millisecond offsets', () => {
    const vtt = [
      'WEBVTT', '',
      '00:00:03.220 --> 00:00:05.110', '<v Dana Reyes>Welcome everyone.</v>', '',
      'cue-2', '00:00:05.500 --> 00:00:07.000', '<v Dana Reyes>Let&apos;s start &amp; go.</v>', '',
      '00:01:02.000 --> 00:01:04.000', '<v Lee Park>Thanks,', 'Dana.</v>', '',
      'NOTE a comment', '',
      '01:00:00.000 --> 01:00:01.000', 'No voice tag here', '',
    ].join('\r\n')
    const out = parseTeamsVtt(vtt)
    expect(out.map((m) => m.speakerId)).toEqual(['Dana Reyes', 'Lee Park', null])
    expect(out[0]!.sentences).toEqual([{ start: 3220, text: 'Welcome everyone.' }, { start: 5500, text: "Let's start & go." }])
    expect(out[1]!.sentences).toEqual([{ start: 62000, text: 'Thanks, Dana.' }])
    expect(out[2]!.sentences[0]!.start).toBe(3_600_000)
    expect(parseTeamsVtt('')).toEqual([])
    const nested = parseTeamsVtt('00:00:01.000 --> 00:00:02.000\n<v A>a <b><i>b</i></b> c</v>')
    expect(nested[0]!.sentences[0]!.text).toBe('a b c')
  })
})

describe('Teams call ids and Graph answers', () => {
  it('gives one stable, linkable id per meeting and transcript', () => {
    const a = teamsCallId('MSo1N2Y5', 'VjIjIzE=')
    expect(a).toMatch(TEAMS_CALL_ID_RX)
    expect(teamsCallId('MSo1N2Y5', 'VjIjIzE=')).toBe(a)
    expect(teamsCallId('MSo1N2Y5', 'other')).not.toBe(a)
  })

  it('reads the meeting id and the transcript list', () => {
    expect(pickMeetingId({ value: [{ id: 'M1' }] })).toBe('M1')
    expect(pickMeetingId({ value: [] })).toBeNull()
    expect(pickMeetingId('nope')).toBeNull()
    const refs = pickTranscriptRefs({ value: [{ id: 'T1', createdDateTime: '2026-10-28T15:01:00Z', endDateTime: '2026-10-28T15:31:00Z' }, { nope: true }] })
    expect(refs).toHaveLength(1)
    expect(refs[0]!.createdAt?.toISOString()).toBe('2026-10-28T15:01:00.000Z')
  })

  it('keeps only the transcripts of this occurrence of a recurring meeting', () => {
    const start = new Date('2026-10-28T15:00:00Z')
    const end = new Date('2026-10-28T16:00:00Z')
    const refs = [
      { transcriptId: 'last-week', createdAt: new Date('2026-10-21T15:01:00Z'), endAt: null },
      { transcriptId: 'this', createdAt: new Date('2026-10-28T15:02:00Z'), endAt: null },
      { transcriptId: 'undated', createdAt: null, endAt: null },
    ]
    expect(transcriptsOfOccurrence(refs, start, end).map((r) => r.transcriptId)).toEqual(['this', 'undated'])
  })

  it('lists the organizer, the attendees and the person once each', () => {
    const parties = eventParties({
      organizerName: 'Dana Reyes', organizerEmail: 'Dana@Example.com',
      attendees: [{ name: 'Dana Reyes', email: 'dana@example.com' }, { name: 'Lee Park', email: 'lee@example.com' }],
    }, 'me@example.com')
    expect(parties.map((p) => p.email)).toEqual(['dana@example.com', 'lee@example.com', 'me@example.com'])
  })

  it('reads a source ref and refuses a broken one', () => {
    expect(parseSourceRef({ meetingId: 'M', transcriptId: 'T', userIds: ['u', 3], eventIds: ['e'] })).toEqual({ meetingId: 'M', transcriptId: 'T', userIds: ['u'], eventIds: ['e'] })
    expect(parseSourceRef({ meetingId: 'M' })).toBeNull()
    expect(parseSourceRef(null)).toBeNull()
  })
})

describe('what a Microsoft token says about the transcript permission', () => {
  it('reads the scopes, and never guesses', () => {
    expect(teamsAccessOf(null)).toBe('not_connected')
    expect(teamsAccessOf(token({ scp: 'Calendars.ReadWrite OnlineMeetingTranscript.Read.All User.Read' }))).toBe('granted')
    expect(teamsAccessOf(token({ scp: 'Calendars.ReadWrite User.Read' }))).toBe('missing')
    expect(teamsAccessOf(token({ roles: [] }))).toBe('unknown')
    expect(teamsAccessOf('opaque-token')).toBe('unknown')
  })
})
