// Microsoft Teams as the call transcript provider (Call Transcripts,
// v1.519.0). Teams has no connection of its own: ImpactIQ reads a meeting's
// transcript through the Microsoft connection each person already has for
// Outlook, so it only ever reaches meetings that person organized or was
// invited to.

// The Microsoft Graph permissions it needs on top of the calendar ones. The
// transcript permission needs a tenant admin's consent, and everyone
// reconnects Outlook once to pick both up.
export const TEAMS_TRANSCRIPT_SCOPES = ['OnlineMeetings.Read', 'OnlineMeetingTranscript.Read.All'] as const

// Whether one person's Microsoft connection carries the transcript
// permission. 'unknown' when the token doesn't say.
export type TeamsAccessState = 'granted' | 'missing' | 'unknown' | 'not_connected'

// GET /api/admin/integrations/teams-transcripts
export interface TeamsTranscriptsSummary {
  // The Microsoft integration (Admin → Integrations) is set up.
  microsoftConfigured: boolean
  autoLink: boolean
  // The App Admin's own Microsoft connection.
  myAccess: TeamsAccessState
  // People with a Microsoft connection on file.
  connectedUsers: number
  indexedTranscripts: number
  lastIndexedAt: string | null
}
