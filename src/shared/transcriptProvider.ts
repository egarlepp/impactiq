// The call transcript provider's name in user-facing text.
//
// Strings outside the provider's own settings card name the provider with
// {{transcriptProvider}}, never literally, the same way {{crm}} names the CRM
// (crmProvider.ts). One provider is active at a time
// (system_settings.transcript_provider, Admin → Integrations → Call
// Transcripts); applyTranscriptWording() (client/i18n) points the variable at
// it. A new provider adds its id and name here.
//
// Text about one provider's own setup (its card on Admin → Integrations,
// errors.gong.* / errors.granola.* / errors.kaia.*, its jobs and health lines) keeps the
// literal name: it is about that product whichever provider is active.

export const TRANSCRIPT_PROVIDER_IDS = ['gong', 'granola', 'teams', 'kaia'] as const
export type TranscriptProviderId = (typeof TRANSCRIPT_PROVIDER_IDS)[number]

export const DEFAULT_TRANSCRIPT_PROVIDER: TranscriptProviderId = 'gong'

const TRANSCRIPT_PROVIDER_NAMES: Record<TranscriptProviderId, string> = {
  gong: 'Gong',
  granola: 'Granola',
  teams: 'Microsoft Teams',
  kaia: 'Kaia',
}

export function transcriptProviderName(provider: TranscriptProviderId): string {
  return TRANSCRIPT_PROVIDER_NAMES[provider]
}

export function isTranscriptProviderId(v: unknown): v is TranscriptProviderId {
  return typeof v === 'string' && (TRANSCRIPT_PROVIDER_IDS as readonly string[]).includes(v)
}

export function transcriptWordingVariables(provider: TranscriptProviderId): { transcriptProvider: string } {
  return { transcriptProvider: TRANSCRIPT_PROVIDER_NAMES[provider] }
}

// ── Whose call is it ──────────────────────────────────────────────────────
//
// Every provider's calls share one index (gong_calls) and one link table
// (activity_gong_calls), so a call id says which provider it came from: Gong
// ids are numeric, Demo Data's start with "demo-gong-", and every later
// provider's start with its own prefix. Only the active provider's calls are
// suggested, searched, linked or fetched; a link made under an earlier
// provider stays on the activity as its snapshot.

export const DEMO_CALL_PREFIX = 'demo-gong-'
export const GRANOLA_CALL_PREFIX = 'granola-'
// A Granola note id is "not_" plus 14 letters or digits.
export const GRANOLA_NOTE_ID_RX = /^not_[a-zA-Z0-9]{14}$/
export const GRANOLA_CALL_ID_RX = /^granola-not_[a-zA-Z0-9]{14}$/
// A Teams call id is "teams-" plus a hash of the meeting and the transcript
// (services/teams/transcripts.ts); the Graph ids themselves stay on the
// index row.
export const TEAMS_CALL_PREFIX = 'teams-'
export const TEAMS_CALL_ID_RX = /^teams-[a-f0-9]{32}$/
// A Kaia call id is "kaia-" plus a hash of the export zip's path
// (services/kaia/recordings.ts); the path itself stays on the index row.
export const KAIA_CALL_PREFIX = 'kaia-'
export const KAIA_CALL_ID_RX = /^kaia-[a-f0-9]{32}$/
export const GONG_CALL_ID_RX = /^\d{1,30}$/

export type CallSource = TranscriptProviderId | 'demo'

export function callSourceOf(callId: string): CallSource {
  if (callId.startsWith(DEMO_CALL_PREFIX)) return 'demo'
  if (callId.startsWith(GRANOLA_CALL_PREFIX)) return 'granola'
  if (callId.startsWith(TEAMS_CALL_PREFIX)) return 'teams'
  if (callId.startsWith(KAIA_CALL_PREFIX)) return 'kaia'
  return 'gong'
}

export function granolaCallId(noteId: string): string {
  return `${GRANOLA_CALL_PREFIX}${noteId}`
}

// The Granola note behind a call id; null for any other provider's call.
export function granolaNoteIdOf(callId: string): string | null {
  if (!GRANOLA_CALL_ID_RX.test(callId)) return null
  return callId.slice(GRANOLA_CALL_PREFIX.length)
}

// A call id a person may ask to link under this provider.
export function isLinkableCallId(provider: TranscriptProviderId, callId: string): boolean {
  if (provider === 'granola') return GRANOLA_CALL_ID_RX.test(callId)
  if (provider === 'teams') return TEAMS_CALL_ID_RX.test(callId)
  if (provider === 'kaia') return KAIA_CALL_ID_RX.test(callId)
  return GONG_CALL_ID_RX.test(callId)
}

// GET /api/gong/provider and the Call Transcripts card.
export interface TranscriptProviderState {
  provider: TranscriptProviderId
  // Whether each provider has a working connection saved.
  configured: Record<TranscriptProviderId, boolean>
}
