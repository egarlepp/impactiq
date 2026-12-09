// What each CRM sales stage means for the money ImpactIQ shows (v1.572.0).
//
//   pipeline   Influenced Pipeline: the deal is still open.
//   won        Impacted ACV: the deal closed won. The headline figure.
//   lost       Impacted, but lost: shown on its own line or in a tooltip, never added to Won.
//   cancelled  Neither influenced nor impacted: never counted or shown.
//   duplicate  Neither influenced nor impacted: never counted or shown.
//
// Salesforce and HubSpot only tell ImpactIQ whether a deal is open, won, or
// closed without a win, so Lost, Cancelled and Duplicate look the same to
// them. An App Admin tells them apart on Admin → Activities and Rules → Sales
// Stages; a stage nobody has set follows the CRM's own closed / won flags.

export const STAGE_OUTCOMES = ['pipeline', 'won', 'lost', 'cancelled', 'duplicate'] as const
export type StageOutcome = (typeof STAGE_OUTCOMES)[number]

export const STAGE_OUTCOME_CRMS = ['salesforce', 'hubspot'] as const
export type StageOutcomeCrm = (typeof STAGE_OUTCOME_CRMS)[number]

/** Stage name → outcome, keyed by `stageKey()`. */
export type StageOutcomeMap = Readonly<Record<string, StageOutcome>>

/** One stage an admin has set: the name as the CRM gives it, and what it counts as. */
export interface SavedStageOutcome {
  stage: string
  outcome: StageOutcome
}

/** What system_settings `crm_stage_outcomes` holds: per CRM, the stages an admin has set. */
export type StageOutcomeSettings = Record<StageOutcomeCrm, SavedStageOutcome[]>

export const STAGE_NAME_MAX = 255

export function isStageOutcome(v: unknown): v is StageOutcome {
  return typeof v === 'string' && (STAGE_OUTCOMES as readonly string[]).includes(v)
}

/** Stage names match without regard to case or surrounding spaces. */
export function stageKey(stage: string): string {
  return stage.trim().toLowerCase()
}

/** What a stage counts as when nobody has set it: the CRM's own flags decide. */
export function defaultStageOutcome(isClosed: boolean | null | undefined, isWon: boolean | null | undefined): StageOutcome {
  if (isWon) return 'won'
  if (isClosed) return 'lost'
  return 'pipeline'
}

/**
 * What a deal counts as: the admin's setting for its stage when there is one,
 * else the CRM's closed / won flags.
 */
export function stageOutcomeOf(
  deal: { stage: string | null | undefined; isClosed: boolean | null | undefined; isWon: boolean | null | undefined },
  map: StageOutcomeMap,
): StageOutcome {
  const set = deal.stage ? map[stageKey(deal.stage)] : undefined
  return set ?? defaultStageOutcome(deal.isClosed, deal.isWon)
}

/** Cancelled and Duplicate deals are left out of every figure. */
export function isExcludedOutcome(o: StageOutcome): boolean {
  return o === 'cancelled' || o === 'duplicate'
}

/**
 * A total ACV split three ways: Influenced Pipeline (open deals), Impacted ACV
 * (Closed Won) and Closed Lost. Cancelled and Duplicate deals are in none of them.
 */
export interface AcvSplit {
  pipeline: number
  won: number
  lost: number
}

export function emptyAcvSplit(): AcvSplit {
  return { pipeline: 0, won: 0, lost: 0 }
}

/** Adds one deal's ACV to the bucket its outcome names; Cancelled and Duplicate add nothing. */
export function addToAcvSplit(split: AcvSplit, outcome: StageOutcome, amount: number): AcvSplit {
  if (!Number.isFinite(amount) || amount === 0) return split
  if (outcome === 'pipeline' || outcome === 'won' || outcome === 'lost') split[outcome] += amount
  return split
}

export function acvSplitTotal(split: AcvSplit): number {
  return split.pipeline + split.won + split.lost
}

export function emptyStageOutcomeSettings(): StageOutcomeSettings {
  return { salesforce: [], hubspot: [] }
}

/** Read the stored setting, dropping anything malformed. The last entry for a stage wins. */
export function normalizeStageOutcomeSettings(raw: unknown): StageOutcomeSettings {
  const out = emptyStageOutcomeSettings()
  if (!raw || typeof raw !== 'object') return out
  for (const crm of STAGE_OUTCOME_CRMS) {
    const list = (raw as Record<string, unknown>)[crm]
    if (!Array.isArray(list)) continue
    const byKey = new Map<string, SavedStageOutcome>()
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const stage = (item as { stage?: unknown }).stage
      const outcome = (item as { outcome?: unknown }).outcome
      if (typeof stage !== 'string' || !isStageOutcome(outcome)) continue
      const clean = stage.trim().slice(0, STAGE_NAME_MAX)
      if (!clean) continue
      byKey.set(stageKey(clean), { stage: clean, outcome })
    }
    out[crm] = [...byKey.values()]
  }
  return out
}

/** The lookup map for one CRM's saved stages. */
export function stageOutcomeMapOf(saved: readonly SavedStageOutcome[]): StageOutcomeMap {
  const map: Record<string, StageOutcome> = {}
  for (const s of saved) map[stageKey(s.stage)] = s.outcome
  return map
}
