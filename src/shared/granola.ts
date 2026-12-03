// Granola connection (Call Transcripts, v1.517.0): types shared by the server
// and Admin → Integrations → Call Transcripts → Granola.
//
// Granola's public API (https://public-api.granola.ai, /v1) takes one API key
// as a Bearer token. A workspace key, which a Granola admin creates under
// Settings → Connectors → Workspace API keys, is the one to use: it is tied to
// no person and reads the notes that are public in the workspace plus the
// notes in spaces with API access on. It can't read private notes, so a
// meeting someone keeps private in Granola never reaches ImpactIQ. A personal
// key works too, and then reads what that one person can.
//
// A Granola note is one recorded meeting. ImpactIQ indexes notes as calls
// (id "granola-<note id>") in the same index Gong's calls use.

export const GRANOLA_API_BASE_URL = 'https://public-api.granola.ai'

export interface GranolaCheck {
  checkedAt: string
  // The key was accepted and a note listing answered.
  ok: boolean
  // Whether a transcript could be read: null when the key reads no note yet,
  // false when a workspace admin turned transcript access off for the API.
  transcripts: boolean | null
}

export interface GranolaConnectionSummary {
  configured: boolean
  // Last 4 characters of the key on file.
  keyHint: string | null
  autoLink: boolean
  lastCheck: GranolaCheck | null
  // Notes in ImpactIQ's index, and when the index last read Granola.
  indexedNotes: number
  lastIndexedAt: string | null
}

// How one transcript line names its speaker before the route resolves it:
// a name Granola resolved, a label such as "Speaker A", or one of these two
// for the person who recorded and for everyone else.
export const GRANOLA_SPEAKER_ME = '@me'
export const GRANOLA_SPEAKER_THEM = '@them'
