import type { GongParty, GongTranscriptMonologue } from '../../../shared/gong.js'
import { GRANOLA_SPEAKER_ME, GRANOLA_SPEAKER_THEM } from '../../../shared/granola.js'
import { granolaRequest } from './client.js'

// A Granola note's transcript (GET /v1/notes/{id}/transcript, paged) in the
// shape the Transcripts tab already reads: runs of lines by one speaker, with
// each line's offset from the first line in milliseconds.

const PAGE_SIZE = 100
// 100 lines a page: enough for a meeting of several hours.
const MAX_PAGES = 80

function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

interface Line { speaker: string | null; text: string; at: number | null }

// Who said a line: the name Granola resolved, else its label ("Speaker A"),
// else the recorder or everyone else when Granola only knows which side.
function speakerKey(raw: unknown): string | null {
  const s = rec(raw)
  if (!s) return null
  const named = str(s['name']) ?? str(s['diarization_label'])
  if (named) return named
  if (s['attribution'] === 'me') return GRANOLA_SPEAKER_ME
  if (s['attribution'] === 'them') return GRANOLA_SPEAKER_THEM
  return null
}

export function pickGranolaTranscriptPage(body: unknown): { lines: Line[]; cursor: string | null } {
  const b = rec(body)
  const list = b && Array.isArray(b['transcript']) ? b['transcript'] : []
  const lines: Line[] = []
  for (const raw of list) {
    const r = rec(raw)
    const text = r ? str(r['text']) : null
    if (!r || !text) continue
    const at = Date.parse(String(r['start_time'] ?? ''))
    lines.push({ speaker: speakerKey(r['speaker']), text, at: Number.isFinite(at) ? at : null })
  }
  const cursor = b && b['hasMore'] === true ? str(b['cursor']) : null
  return { lines, cursor }
}

export function toMonologues(lines: Line[]): GongTranscriptMonologue[] {
  const first = lines.find((l) => l.at !== null)?.at ?? null
  const out: GongTranscriptMonologue[] = []
  let last = 0
  for (const l of lines) {
    const start = l.at !== null && first !== null ? Math.max(0, l.at - first) : last
    last = start
    const prev = out[out.length - 1]
    if (prev && prev.speakerId === l.speaker) prev.sentences.push({ start, text: l.text })
    else out.push({ speakerId: l.speaker, topic: null, sentences: [{ start, text: l.text }] })
  }
  return out
}

// Null when Granola has no transcript for the note (404), or when a
// workspace admin turned transcript access off for the API (403).
export async function fetchGranolaTranscript(noteId: string): Promise<GongTranscriptMonologue[] | null> {
  const lines: Line[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await granolaRequest(`/v1/notes/${noteId}/transcript`, {
      query: { page_size: String(PAGE_SIZE), cursor: cursor ?? undefined },
      allowStatuses: [403, 404],
    })
    if (res.status === 403 || res.status === 404) return page === 0 ? null : toMonologues(lines)
    const { lines: more, cursor: next } = pickGranolaTranscriptPage(res.body)
    lines.push(...more)
    if (!next) break
    cursor = next
  }
  return toMonologues(lines)
}

// The speakers of a Granola transcript as parties the Transcripts tab can
// name. A speaker whose name matches an attendee becomes that attendee; the
// recorder ("@me") is the note's owner; any other speaker is listed under its
// own label, and "@them" stays unnamed.
export function granolaSpeakerParties(parties: GongParty[], monologues: GongTranscriptMonologue[], ownerEmail: string | null): GongParty[] {
  const out = parties.map((p) => ({ ...p }))
  const labels = [...new Set(monologues.map((m) => m.speakerId).filter((s): s is string => !!s))]
  for (const label of labels) {
    if (label === GRANOLA_SPEAKER_THEM) continue
    const match = label === GRANOLA_SPEAKER_ME
      ? out.find((p) => !p.speakerId && !!ownerEmail && p.email === ownerEmail)
      : out.find((p) => !p.speakerId && !!p.name && p.name.toLowerCase() === label.toLowerCase())
    if (match) { match.speakerId = label; continue }
    if (label === GRANOLA_SPEAKER_ME) continue
    out.push({ name: label, email: null, title: null, affiliation: 'unknown', speakerId: label, gongUserId: null })
  }
  return out
}
