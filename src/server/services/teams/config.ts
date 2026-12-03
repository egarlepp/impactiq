import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { systemSettings } from '../../../../drizzle/schema.js'

// Microsoft Teams transcripts have one setting of their own: whether a
// transcript found for a meeting is linked to the activity logged from that
// meeting. The connection itself is the Microsoft integration.
const KEY = 'teams_transcripts_config'

export interface TeamsTranscriptsConfig { autoLink: boolean }

export async function getTeamsTranscriptsConfig(): Promise<TeamsTranscriptsConfig> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, KEY)).limit(1)
  const v = (row?.value ?? {}) as Record<string, unknown>
  return { autoLink: v['autoLink'] !== false }
}

export async function saveTeamsTranscriptsConfig(value: TeamsTranscriptsConfig): Promise<void> {
  await db.insert(systemSettings).values({ key: KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } })
}
