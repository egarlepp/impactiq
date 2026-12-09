import { and, eq, isNotNull } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, crmOpportunityCoverage, systemSettings } from '../../../../drizzle/schema.js'
import {
  defaultStageOutcome, emptyStageOutcomeSettings, normalizeStageOutcomeSettings, stageKey, stageOutcomeMapOf,
  type StageOutcome, type StageOutcomeCrm, type StageOutcomeMap, type StageOutcomeSettings,
} from '../../../shared/stageOutcomes.js'
import { getCrmProviderId } from './providerSetting.js'
import { getAdminSfConnection } from '../salesforce/client.js'
import { getDealStages } from '../hubspot/metadata.js'
import { logSafe } from '../../lib/logSafe.js'

// Admin → Activities and Rules → Sales Stages (src/shared/stageOutcomes.ts).
// One app-wide setting in system_settings, kept per CRM so switching CRM on a
// new install never applies one CRM's stage names to the other. Cached
// briefly: every money figure on the dashboards and the Activities page reads
// it. A write from this process clears the cache; a restore or another
// instance's write shows up within the TTL.
const KEY = 'crm_stage_outcomes'
const CACHE_TTL_MS = 30_000
let cache: { value: StageOutcomeSettings; at: number } | null = null

export async function getStageOutcomeSettings(): Promise<StageOutcomeSettings> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value
  try {
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, KEY)).limit(1)
    const value = normalizeStageOutcomeSettings(row?.value)
    cache = { value, at: Date.now() }
    return value
  } catch {
    return emptyStageOutcomeSettings()
  }
}

export function clearStageOutcomeCache(): void {
  cache = null
}

export async function saveStageOutcomeSettings(value: StageOutcomeSettings): Promise<StageOutcomeSettings> {
  const clean = normalizeStageOutcomeSettings(value)
  await db.insert(systemSettings).values({ key: KEY, value: clean })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: clean, updatedAt: new Date() } })
  cache = { value: clean, at: Date.now() }
  return clean
}

/** The CRM whose stages count right now, or null with no CRM chosen. */
export async function activeStageCrm(): Promise<StageOutcomeCrm | null> {
  const id = await getCrmProviderId()
  return id === 'salesforce' || id === 'hubspot' ? id : null
}

/** The active CRM's stage map. Empty (every deal follows the CRM's flags) with no CRM chosen. */
export async function getStageOutcomeMap(): Promise<StageOutcomeMap> {
  const crm = await activeStageCrm()
  if (!crm) return {}
  return stageOutcomeMapOf((await getStageOutcomeSettings())[crm])
}

export interface SalesStageRow {
  /** The stage name as deals carry it (Salesforce StageName, the HubSpot stage label). */
  stage: string
  /** The HubSpot pipeline it belongs to, when there are several; null on Salesforce. */
  group: string | null
  /** What the CRM's own closed / won flags make it. Null when nothing says (a stage only an admin saved). */
  crmDefault: StageOutcome | null
  /** What it counts as now: the saved setting, else crmDefault, else pipeline. */
  outcome: StageOutcome
  /** An admin has saved this stage. False means new or renamed since the last save. */
  saved: boolean
  /** The CRM still lists it. False for a stage only seen on deals or in the saved setting. */
  inCrm: boolean
}

export interface SalesStagesList {
  crm: StageOutcomeCrm | null
  /** Whether the CRM's stage list could be read just now. */
  live: boolean
  stages: SalesStageRow[]
}

interface Seen { stage: string; group: string | null; crmDefault: StageOutcome | null; inCrm: boolean; order: number }

/** Salesforce: every Opportunity stage, from OpportunityStage on the admin connection. */
async function salesforceStages(): Promise<Seen[] | null> {
  const conn = await getAdminSfConnection()
  if (!conn) return null
  const res = await conn.query<{ ApiName?: string; MasterLabel?: string; IsClosed?: boolean; IsWon?: boolean; SortOrder?: number }>(
    'SELECT ApiName, MasterLabel, IsClosed, IsWon, SortOrder FROM OpportunityStage WHERE IsActive = true ORDER BY SortOrder',
  )
  return (res.records ?? []).flatMap((r, i) => {
    const stage = (r.ApiName ?? r.MasterLabel ?? '').trim()
    return stage ? [{ stage, group: null, crmDefault: defaultStageOutcome(!!r.IsClosed, !!r.IsWon), inCrm: true, order: i }] : []
  })
}

/** HubSpot: every deal pipeline's stages, by label (deals carry the label). */
async function hubspotStages(): Promise<Seen[]> {
  const stages = await getDealStages()
  const pipelines = new Set([...stages.values()].map((s) => s.pipelineLabel))
  return [...stages.values()].map((s, i) => ({
    stage: s.label,
    group: pipelines.size > 1 ? s.pipelineLabel : null,
    crmDefault: defaultStageOutcome(s.isClosed, s.isWon),
    inCrm: true,
    order: i,
  }))
}

/** Stages seen on deals ImpactIQ already holds, with the flags they came with. */
async function stagesOnDeals(): Promise<Seen[]> {
  const [acts, cov] = await Promise.all([
    db.selectDistinct({ stage: activities.salesStage, isClosed: activities.crmIsClosed, isWon: activities.crmIsWon })
      .from(activities)
      .where(and(eq(activities.crmWhatType, 'Opportunity'), isNotNull(activities.salesStage))),
    db.selectDistinct({ stage: crmOpportunityCoverage.stageName, isClosed: crmOpportunityCoverage.isClosed, isWon: crmOpportunityCoverage.isWon })
      .from(crmOpportunityCoverage)
      .where(isNotNull(crmOpportunityCoverage.stageName)),
  ])
  return [...acts, ...cov].flatMap((r) => {
    const stage = r.stage?.trim()
    return stage ? [{ stage, group: null, crmDefault: defaultStageOutcome(r.isClosed, r.isWon), inCrm: false, order: Number.MAX_SAFE_INTEGER }] : []
  })
}

/**
 * The Sales Stages page: the CRM's stages in the CRM's order, then stages seen
 * only on deals or only in the saved setting. A CRM that can't be read leaves
 * the deals and the setting to go on, so the page still works.
 */
export async function listSalesStages(): Promise<SalesStagesList> {
  const crm = await activeStageCrm()
  if (!crm) return { crm: null, live: false, stages: [] }
  let live: Seen[] | null = null
  try {
    live = crm === 'salesforce' ? await salesforceStages() : await hubspotStages()
  } catch (e) {
    console.warn('[sales-stages] could not read the CRM stage list:', logSafe(e instanceof Error ? e.message : String(e)))
    live = null
  }
  const saved = (await getStageOutcomeSettings())[crm]
  const savedBy = new Map(saved.map((s) => [stageKey(s.stage), s]))

  const rows = new Map<string, Seen>()
  for (const s of live ?? []) if (!rows.has(stageKey(s.stage))) rows.set(stageKey(s.stage), s)
  for (const s of await stagesOnDeals()) {
    const k = stageKey(s.stage)
    const cur = rows.get(k)
    if (!cur) rows.set(k, s)
    else if (!cur.inCrm && cur.crmDefault === 'pipeline' && s.crmDefault !== 'pipeline') cur.crmDefault = s.crmDefault
  }
  for (const s of saved) {
    const k = stageKey(s.stage)
    if (!rows.has(k)) rows.set(k, { stage: s.stage, group: null, crmDefault: null, inCrm: false, order: Number.MAX_SAFE_INTEGER })
  }

  const stages = [...rows.entries()]
    .sort(([, a], [, b]) => (a.order - b.order) || a.stage.localeCompare(b.stage))
    .map(([k, s]): SalesStageRow => {
      const set = savedBy.get(k)
      return {
        stage: s.stage,
        group: s.group,
        crmDefault: s.crmDefault,
        outcome: set?.outcome ?? s.crmDefault ?? 'pipeline',
        saved: !!set,
        inCrm: s.inCrm,
      }
    })
  return { crm, live: live !== null, stages }
}
