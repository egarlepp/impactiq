// "Draft With AI" beside the Event description on the activity form (v1.616.0).
// The description is what write-back sends to the CRM, so the draft never
// reads a private note, and nothing is saved until the owner saves the form.

/** Typed notes sent for an activity that isn't saved yet. */
export const DRAFT_NOTES_MAX_CHARS = 20_000
/** How much source text one request reads. */
export const DRAFT_SOURCE_MAX_CHARS = 16_000
export const DRAFT_DESCRIPTION_MAX_CHARS = 2_000

export type DraftDescriptionBlockedReason = 'demo_account' | 'demo_data' | 'over_budget' | 'team_over_budget'

export interface DraftDescriptionStatus {
  /** False hides the button: not the owner, or AI is off for the install or the team. */
  visible: boolean
  /** Shown on a disabled button. */
  blockedReason: DraftDescriptionBlockedReason | null
}

export interface DraftDescriptionResult {
  text: string
  sources: {
    notes: number
    aiNotes: number
    /** Private material left out on purpose: the CRM would show it. */
    privateSkipped: number
  }
  /** The notes were longer than one request reads. */
  truncated: boolean
}
