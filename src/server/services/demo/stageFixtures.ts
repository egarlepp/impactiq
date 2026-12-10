import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { systemSettings } from '../../../../drizzle/schema.js'
import { stageKey, type StageOutcome } from '../../../shared/stageOutcomes.js'
import { getStageOutcomeSettings, saveStageOutcomeSettings } from '../crm/stageOutcomes.js'
import { demoStage, type DemoCrm } from './crmFixtures.js'

// Admin → Sales Stages for Demo Data (v1.585.0, src/shared/stageOutcomes.ts). The demo
// CRM data has a Cancelled and a Duplicate deal. The CRM's own flags only say "closed,
// not won", so without a setting both would count as Closed Lost. Generate sets those
// two stages on the setting for the CRM the demo data speaks, and Remove takes them
// off again. Sales Stages is one setting for the whole install, so only stages
// nobody has set already are added, and Remove takes off only what Generate added
// and nobody has changed since (kept in system_settings `demo_stage_outcomes_seed`).

/** The stages of the demo deals that are neither won nor lost, in the demo fixtures' Salesforce names. */
export const DEMO_STAGE_OUTCOMES: { stage: string; outcome: StageOutcome }[] = [
  { stage: 'Closed Cancelled', outcome: 'cancelled' },
  { stage: 'Closed Duplicate', outcome: 'duplicate' },
]

const SEED_KEY = 'demo_stage_outcomes_seed'

interface StageSeed {
  crm: DemoCrm
  stages: { stage: string; outcome: StageOutcome }[]
}

function readSeed(raw: unknown): StageSeed | null {
  if (!raw || typeof raw !== 'object') return null
  const { crm, stages } = raw as { crm?: unknown; stages?: unknown }
  if (crm !== 'salesforce' && crm !== 'hubspot') return null
  if (!Array.isArray(stages)) return null
  const clean = stages.flatMap((s) => {
    const stage = (s as { stage?: unknown })?.stage
    const outcome = (s as { outcome?: unknown })?.outcome
    return typeof stage === 'string' && typeof outcome === 'string' && DEMO_STAGE_OUTCOMES.some((d) => d.outcome === outcome)
      ? [{ stage, outcome: outcome as StageOutcome }]
      : []
  })
  return { crm, stages: clean }
}

/** Sets the demo deals' Cancelled and Duplicate stages where nobody has set them. Returns how many it set. */
export async function seedDemoStageOutcomes(crm: DemoCrm): Promise<number> {
  const settings = await getStageOutcomeSettings()
  const taken = new Set(settings[crm].map((s) => stageKey(s.stage)))
  const added = DEMO_STAGE_OUTCOMES
    .map((d) => ({ stage: demoStage(d.stage, crm), outcome: d.outcome }))
    .filter((d) => !taken.has(stageKey(d.stage)))
  if (added.length === 0) return 0
  await saveStageOutcomeSettings({ ...settings, [crm]: [...settings[crm], ...added] })
  const seed: StageSeed = { crm, stages: added }
  await db.insert(systemSettings).values({ key: SEED_KEY, value: seed })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: seed, updatedAt: new Date() } })
  return added.length
}

/** Takes off the stages Generate set, unless an admin has changed them since. Returns how many it took off. */
export async function removeDemoStageOutcomes(): Promise<number> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, SEED_KEY)).limit(1)
  const seed = readSeed(row?.value)
  if (seed && seed.stages.length > 0) {
    const settings = await getStageOutcomeSettings()
    const ours = new Set(seed.stages.map((s) => `${stageKey(s.stage)}:${s.outcome}`))
    const kept = settings[seed.crm].filter((s) => !ours.has(`${stageKey(s.stage)}:${s.outcome}`))
    const removed = settings[seed.crm].length - kept.length
    if (removed > 0) await saveStageOutcomeSettings({ ...settings, [seed.crm]: kept })
    await db.delete(systemSettings).where(eq(systemSettings.key, SEED_KEY))
    return removed
  }
  if (row) await db.delete(systemSettings).where(eq(systemSettings.key, SEED_KEY))
  return 0
}
