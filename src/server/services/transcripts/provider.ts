import { eq, sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { db } from '../../db/index.js'
import { systemSettings } from '../../../../drizzle/schema.js'
import {
  DEFAULT_TRANSCRIPT_PROVIDER,
  DEMO_CALL_PREFIX,
  GRANOLA_CALL_PREFIX,
  KAIA_CALL_PREFIX,
  TEAMS_CALL_PREFIX,
  TRANSCRIPT_PROVIDER_IDS,
  isTranscriptProviderId,
  type TranscriptProviderId,
  type TranscriptProviderState,
} from '../../../shared/transcriptProvider.js'

// The install's call transcript provider (Call Transcripts, v1.517.0). One at
// a time, chosen on Admin → Integrations → Call Transcripts and kept in
// system_settings. An install that never chose is on Gong, which is what
// every install had before the choice existed.
//
// Switching is allowed at any time and deletes nothing: the other provider's
// connection, index rows and cached transcripts stay where they are, its jobs
// stand down (jobReadiness.ts), and its calls stop being suggested, searched,
// linked or fetched (activeCallScope()). Links already on activities keep
// their snapshot.
const KEY = 'transcript_provider'

export async function getActiveTranscriptProvider(): Promise<TranscriptProviderId> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, KEY)).limit(1)
  const v = (row?.value ?? {}) as Record<string, unknown>
  return isTranscriptProviderId(v['provider']) ? v['provider'] : DEFAULT_TRANSCRIPT_PROVIDER
}

export async function setActiveTranscriptProvider(provider: TranscriptProviderId): Promise<void> {
  const value = { provider }
  await db.insert(systemSettings).values({ key: KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } })
}

export async function isTranscriptProviderConfigured(provider: TranscriptProviderId): Promise<boolean> {
  if (provider === 'granola') {
    const { isGranolaConfigured } = await import('../granola/config.js')
    return isGranolaConfigured()
  }
  if (provider === 'teams') {
    // Teams has no connection of its own: it reads each person's meetings
    // through the Microsoft connection they already have for Outlook.
    const { getMsIntegrationConfig } = await import('../config/integrations.js')
    return getMsIntegrationConfig() !== null
  }
  if (provider === 'kaia') {
    const { isKaiaConfigured } = await import('../kaia/config.js')
    return isKaiaConfigured()
  }
  const { isGongConfigured } = await import('../gong/config.js')
  return isGongConfigured()
}

// The active provider has a working connection. What every transcript
// feature checks before it shows.
export async function isActiveTranscriptProviderConfigured(): Promise<boolean> {
  return isTranscriptProviderConfigured(await getActiveTranscriptProvider())
}

// This provider is the active one and connected: what its jobs wait for.
export async function isTranscriptProviderLive(provider: TranscriptProviderId): Promise<boolean> {
  if ((await getActiveTranscriptProvider()) !== provider) return false
  return isTranscriptProviderConfigured(provider)
}

export async function getTranscriptProviderState(): Promise<TranscriptProviderState> {
  const configured = {} as Record<TranscriptProviderId, boolean>
  for (const id of TRANSCRIPT_PROVIDER_IDS) configured[id] = await isTranscriptProviderConfigured(id)
  return { provider: await getActiveTranscriptProvider(), configured }
}

// The call index rows that belong to one provider (transcriptProvider.ts,
// "Whose call is it"). Never matches Demo Data's calls.
export function providerCallScope(provider: TranscriptProviderId, col: AnyPgColumn): SQL {
  if (provider === 'granola') return sql`${col} LIKE ${GRANOLA_CALL_PREFIX + '%'}`
  if (provider === 'teams') return sql`${col} LIKE ${TEAMS_CALL_PREFIX + '%'}`
  if (provider === 'kaia') return sql`${col} LIKE ${KAIA_CALL_PREFIX + '%'}`
  return sql`(${col} NOT LIKE ${DEMO_CALL_PREFIX + '%'} AND ${col} NOT LIKE ${GRANOLA_CALL_PREFIX + '%'} AND ${col} NOT LIKE ${TEAMS_CALL_PREFIX + '%'} AND ${col} NOT LIKE ${KAIA_CALL_PREFIX + '%'})`
}
