// Deal Discovery Check (v1.619.0): across every call on a deal, which of the
// things a team should find out came up, and which nobody has asked about yet.
// The checklist is eight fixed topics plus the approved Open-Ended Questions
// of the deal's products. It reads call transcripts only, never written notes,
// and it is about the deal, never about a person.
import { AI_NOTE_MEDDPICC_KEYS, type AiNoteMeddpiccKey } from './aiNotes.js'

export const DISCOVERY_TOPICS = AI_NOTE_MEDDPICC_KEYS
export type DiscoveryTopic = AiNoteMeddpiccKey

/** The newest calls of a deal that are read. */
export const DISCOVERY_CALLS_MAX = 12
/** Calls read by one request; the screen asks again until none is left. */
export const DISCOVERY_CALLS_PER_REQUEST = 3
export const DISCOVERY_QUESTIONS_MAX = 32

/** Where a call covered an item. `text` is what was learned, empty when only the moment is known. */
export interface DiscoveryFind { startMs: number; text: string; answered: boolean }
/** Per checklist item: the find, or null when the call was read and didn't cover it. */
export type DiscoveryReadItems = Record<string, DiscoveryFind | null>

export type DiscoveryStatus = 'missing' | 'unanswered' | 'answered'
export const DISCOVERY_STATUSES = ['missing', 'unanswered', 'answered'] as const satisfies readonly DiscoveryStatus[]

export interface DiscoveryItem {
  key: string
  /** One of the fixed topics, worded by the reader's language; null for a Playbooks question. */
  topic: DiscoveryTopic | null
  question: string | null
  status: DiscoveryStatus
  /** Best first: answered before unanswered, then the latest call. */
  finds: (DiscoveryFind & { callId: string })[]
}

export interface DiscoveryCall {
  callId: string
  activityId: string
  title: string
  date: string
  /** read: every item was checked. waiting: not read, or not for every item. none: no transcript. */
  state: 'read' | 'waiting' | 'none'
}

export interface DealDiscoveryView {
  visible: boolean
  blockedReason: 'demo_account' | 'demo_data' | 'over_budget' | 'team_over_budget' | 'transcripts_off' | null
  /** Submitted meetings on the deal, and how many have a call linked. */
  meetings: number
  meetingsWithCall: number
  calls: DiscoveryCall[]
  /** Older calls past DISCOVERY_CALLS_MAX, not read. */
  olderCalls: number
  items: DiscoveryItem[]
}

export const NO_DEAL_DISCOVERY: DealDiscoveryView = {
  visible: false, blockedReason: null, meetings: 0, meetingsWithCall: 0, calls: [], olderCalls: 0, items: [],
}

export interface ChecklistEntry { key: string; topic: DiscoveryTopic | null; question: string | null }

/** Puts what each read call covered together, one entry per checklist item. `reads` runs newest call first. */
export function discoveryItems(checklist: readonly ChecklistEntry[], reads: readonly { callId: string; items: DiscoveryReadItems }[]): DiscoveryItem[] {
  return checklist.map((c) => {
    const finds = reads.flatMap((r) => { const f = r.items[c.key]; return f ? [{ ...f, callId: r.callId }] : [] })
      .sort((a, b) => Number(b.answered) - Number(a.answered))
    return { ...c, finds, status: finds.length === 0 ? 'missing' : finds[0]!.answered ? 'answered' : 'unanswered' }
  })
}
