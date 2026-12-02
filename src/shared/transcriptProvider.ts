// The call transcript provider's name in user-facing text.
//
// Strings outside the provider's own settings card name the provider with
// {{transcriptProvider}}, never literally, the same way {{crm}} names the CRM
// (crmProvider.ts). Gong is the only provider today, so the variable always
// resolves to "Gong"; when a second provider is added, its name goes in
// TRANSCRIPT_PROVIDER_NAMES and applyTranscriptWording() (client/i18n) points
// the variable at the active one.
//
// Text about one provider's own setup (the Gong card on Admin → Integrations,
// errors.gong.*, the Gong job and health lines) keeps the literal name: it is
// about that product whichever provider is active.

export const TRANSCRIPT_PROVIDER_IDS = ['gong'] as const
export type TranscriptProviderId = (typeof TRANSCRIPT_PROVIDER_IDS)[number]

export const DEFAULT_TRANSCRIPT_PROVIDER: TranscriptProviderId = 'gong'

const TRANSCRIPT_PROVIDER_NAMES: Record<TranscriptProviderId, string> = {
  gong: 'Gong',
}

export function isTranscriptProviderId(v: unknown): v is TranscriptProviderId {
  return typeof v === 'string' && (TRANSCRIPT_PROVIDER_IDS as readonly string[]).includes(v)
}

export function transcriptWordingVariables(provider: TranscriptProviderId): { transcriptProvider: string } {
  return { transcriptProvider: TRANSCRIPT_PROVIDER_NAMES[provider] }
}
