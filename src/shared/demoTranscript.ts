// A demo's call transcript (v1.583.0, docs/demos.md "The call transcript").
// The owner attaches it once and Coaching and the wrap-up's From Transcript
// read it. Two kinds:
//  - a file or pasted text, kept with the demo (table demo_transcripts) with
//    no time limit, App Health watching the table's size;
//  - a call from the transcript provider, linked to the demo's activity. Only
//    the link is kept; the transcript stays with the provider and is read from
//    there each time.
// A kept file or paste wins over linked calls. The text itself is never sent
// back to the browser: the card shows its name, size and when it was added.

import { DEMO_TRANSCRIPT_MAX_CHARS, DEMO_TRANSCRIPT_MIN_CHARS, DEMO_TRANSCRIPT_NAME_MAX, cleanTranscriptText } from './demoAssessment.js'

export const DEMO_TRANSCRIPT_KINDS = ['upload', 'paste'] as const
export type DemoTranscriptKind = (typeof DEMO_TRANSCRIPT_KINDS)[number]

export function isDemoTranscriptKind(v: unknown): v is DemoTranscriptKind {
  return typeof v === 'string' && (DEMO_TRANSCRIPT_KINDS as readonly string[]).includes(v)
}

/** A file is refused before it is read when it is far beyond what a transcript holds. */
export const DEMO_TRANSCRIPT_FILE_MAX_BYTES = DEMO_TRANSCRIPT_MAX_CHARS * 4
export const DEMO_TRANSCRIPT_FILE_ACCEPT = '.txt,.vtt,.srt,.md,text/plain,text/vtt'
export { DEMO_TRANSCRIPT_MAX_CHARS, DEMO_TRANSCRIPT_MIN_CHARS, DEMO_TRANSCRIPT_NAME_MAX }

/** A kept file or paste, without its text. */
export interface DemoStoredTranscript {
  kind: DemoTranscriptKind
  fileName: string | null
  chars: number
  attachedAt: string
}

/** A provider call linked to the demo's activity. */
export interface DemoLinkedCall {
  id: string
  title: string | null
  startedAt: string | null
  durationS: number | null
}

/** What `GET /api/demos/:id/transcript` answers. Owner only; anyone else gets `visible: false`. */
export interface DemoTranscriptView {
  visible: boolean
  stored: DemoStoredTranscript | null
  calls: DemoLinkedCall[]
  /**
   * The demo's activity, when calls can be attached from the transcript
   * provider: the owner's own activity and a provider ready for it. Null
   * leaves only Upload and Paste.
   */
  providerActivityId: string | null
}

export const HIDDEN_DEMO_TRANSCRIPT: DemoTranscriptView = { visible: false, stored: null, calls: [], providerActivityId: null }

/** Whether anything is attached for Coaching and the wrap-up to read. */
export function demoTranscriptAttached(view: Pick<DemoTranscriptView, 'stored' | 'calls'>): boolean {
  return view.stored !== null || view.calls.length > 0
}

/**
 * Whether the demo's rail shows the transcript card: once the demo has ended
 * (a finished run or a disposition), and with No-Show or Cancelled only while
 * something is attached (there is no call to add).
 */
export function demoTranscriptCardShown(demo: { runEndedAt: string | null; disposition: string | null }, attached: boolean): boolean {
  if (!demo.runEndedAt && !demo.disposition) return false
  if (demo.disposition === 'no_show' || demo.disposition === 'cancelled') return attached
  return true
}

/** The card asks for a transcript: the demo ended, was held or not yet reviewed, and nothing is attached. */
export function demoTranscriptReminder(demo: { runEndedAt: string | null; disposition: string | null }, attached: boolean): boolean {
  return !attached && demoTranscriptCardShown(demo, attached)
}

/** The text to keep: caption markup removed, then measured against the limits. */
export function storableTranscript(raw: string): { text: string } | { error: 'too_short' | 'too_long' } {
  const text = cleanTranscriptText(raw)
  if (text.length < DEMO_TRANSCRIPT_MIN_CHARS) return { error: 'too_short' }
  if (text.length > DEMO_TRANSCRIPT_MAX_CHARS) return { error: 'too_long' }
  return { text }
}
