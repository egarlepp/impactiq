import type { AiFeature } from '../../../shared/ai.js'
import { getAiNotesTeam, teamOverLimit } from '../aiNotes/generate.js'
import { isDemoAccount } from '../demo/demoAccount.js'
import { aiAvailability, type AiResult } from './gateway.js'

// One answer for "can this person run this AI feature for this team", for
// actions charged to a team outside Demos (v1.616.0): the team's AI switch and
// monthly limit, the feature's own switch, the app-wide budget, Demo Data.

export type TeamAiBlockedReason = 'demo_account' | 'demo_data' | 'over_budget' | 'team_over_budget'

export interface TeamAiStatus {
  /** False: AI is off for the install, the feature or the team, so the action isn't shown at all. */
  visible: boolean
  /** Shown on a disabled action. */
  blockedReason: TeamAiBlockedReason | null
}

export const AI_HIDDEN: TeamAiStatus = { visible: false, blockedReason: null }

/** No provider call. */
export async function teamAiStatus(callerId: string, teamId: string, feature: AiFeature): Promise<TeamAiStatus> {
  const team = await getAiNotesTeam(teamId)
  if (!team?.enabled) return AI_HIDDEN
  if (await isDemoAccount(callerId)) return { visible: true, blockedReason: 'demo_account' }
  if (team.isDemo) return { visible: true, blockedReason: 'demo_data' }
  const availability = await aiAvailability(feature)
  if (!availability.ok) return availability.reason === 'over_budget' ? { visible: true, blockedReason: 'over_budget' } : AI_HIDDEN
  if (await teamOverLimit(team)) return { visible: true, blockedReason: 'team_over_budget' }
  return { visible: true, blockedReason: null }
}

export interface AiRefusal { status: number; error: string }

export const TEAM_AI_REFUSAL: Record<TeamAiBlockedReason, AiRefusal> = {
  demo_account: { status: 409, error: 'errors.ai.demo_account' },
  demo_data: { status: 409, error: 'errors.team_ai.demo_data' },
  over_budget: { status: 503, error: 'errors.demo_assessment.over_budget' },
  team_over_budget: { status: 409, error: 'errors.demo_assessment.team_over_budget' },
}
const UNAVAILABLE: AiRefusal = { status: 503, error: 'errors.team_ai.unavailable' }

/** Why the action is refused right now, or null. */
export function teamAiRefusal(s: TeamAiStatus): AiRefusal | null {
  if (s.blockedReason) return TEAM_AI_REFUSAL[s.blockedReason]
  return s.visible ? null : UNAVAILABLE
}

/** A failed runAi() as an answer; `failed` is the feature's own "try again" key. */
export function aiFailure(result: Extract<AiResult, { ok: false }>, failed: string): AiRefusal {
  if (result.reason === 'over_budget' || result.reason === 'demo_account') return TEAM_AI_REFUSAL[result.reason]
  if (result.reason === 'disabled' || result.reason === 'no_provider') return UNAVAILABLE
  return { status: 502, error: failed }
}
