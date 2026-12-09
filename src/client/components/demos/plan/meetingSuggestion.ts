import type { Suggestion } from '../../../hooks/useSuggestions.js'
import type { DemoMeetingPrefill } from '../../../../shared/demoMeeting.js'

// What Plan a Demo starts from for a meeting suggested on the Activities page:
// its type, owner, the people on the invite and the suggested record. Used by
// the suggested card's Plan Demo button and, since v1.574.0, by the Outlook
// meeting picker on Plan a Demo itself. A private meeting's subject and
// invitees stay behind.

/** The record the card has picked: the person's own choice, else the suggested Opportunity, else the Account. */
export type SuggestedRecord = { id: string; type: 'Opportunity' | 'Account'; name: string }

export function suggestionRecord(s: Suggestion): SuggestedRecord | null {
  return s.userOverrideSfWhat
    ?? (s.suggestedOpportunity ? { id: s.suggestedOpportunity.id, type: 'Opportunity', name: s.suggestedOpportunity.name } : null)
    ?? (s.suggestedAccount ? { id: s.suggestedAccount.id, type: 'Account', name: s.suggestedAccount.name } : null)
}

export function meetingPrefillFromSuggestion(s: Suggestion, record: SuggestedRecord | null = suggestionRecord(s)): DemoMeetingPrefill {
  return {
    id: s.outlookEventId,
    title: s.isPrivate ? null : s.subject,
    start: s.start,
    end: s.end,
    context: {
      typeName: s.suggestedActivityTypeName,
      typeColor: s.suggestedActivityTypeColor,
      meetingOwner: s.meetingOwner,
      attendees: s.isPrivate ? [] : (s.attendees ?? []).map((a) => ({ name: a.name ?? a.email ?? '', email: a.email ?? null })),
      crm: record
        ? {
          ...record,
          accountName: record.type === 'Account'
            ? record.name
            : record.id === s.suggestedOpportunity?.id ? s.suggestedOpportunity.accountName ?? null : null,
          accountId: record.type === 'Opportunity' && record.id === s.suggestedOpportunity?.id
            ? s.suggestedOpportunity.accountId ?? null
            : null,
        }
        : null,
    },
  }
}
