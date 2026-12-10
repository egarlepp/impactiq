import { asc, eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activityGongCalls, demoTranscripts, demos, gongCalls } from '../../../../drizzle/schema.js'
import { HIDDEN_DEMO_TRANSCRIPT, type DemoLinkedCall, type DemoTranscriptKind, type DemoTranscriptView } from '../../../shared/demoTranscript.js'
import { linkedCallIds, loadTranscriptCalls } from '../aiNotes/generate.js'
import { transcriptText } from '../aiNotes/prompt.js'
import { pullableActivityId } from './assessment.js'

// A demo's call transcript (v1.583.0, src/shared/demoTranscript.ts). The owner
// attaches it once; Coaching and the wrap-up's From Transcript read it through
// demoTranscriptText(). A kept file or paste wins over the calls linked to the
// demo's activity. The kept text never leaves the server except into the AI
// request the owner clicks.

type TranscriptDemo = Pick<typeof demos.$inferSelect, 'id' | 'userId' | 'teamId' | 'activityId'>

/** The provider calls linked to the demo's activity, oldest link first, without their transcripts. */
async function linkedCalls(activityId: string | null): Promise<DemoLinkedCall[]> {
  if (!activityId) return []
  const ids = await linkedCallIds(activityId)
  if (ids.length === 0) return []
  const links = await db.select().from(activityGongCalls).where(eq(activityGongCalls.activityId, activityId)).orderBy(asc(activityGongCalls.linkedAt))
  const indexed = await db.select().from(gongCalls).where(inArray(gongCalls.id, ids))
  const byId = new Map(indexed.map((c) => [c.id, c]))
  return links.map((l) => {
    const c = byId.get(l.gongCallId)
    return {
      id: l.gongCallId,
      title: c?.title ?? l.title,
      startedAt: (c?.startedAt ?? l.startedAt)?.toISOString() ?? null,
      durationS: c?.durationS ?? l.durationS,
    }
  })
}

/** The card for this caller: the owner sees what is attached, anyone else nothing. */
export async function buildDemoTranscriptView(callerId: string, demo: TranscriptDemo): Promise<DemoTranscriptView> {
  if (demo.userId !== callerId) return HIDDEN_DEMO_TRANSCRIPT
  const [row] = await db.select({
    kind: demoTranscripts.kind, fileName: demoTranscripts.fileName, chars: demoTranscripts.chars, attachedAt: demoTranscripts.attachedAt,
  }).from(demoTranscripts).where(eq(demoTranscripts.demoId, demo.id)).limit(1)
  const activityId = await pullableActivityId(demo)
  return {
    visible: true,
    stored: row ? { kind: row.kind, fileName: row.fileName, chars: row.chars, attachedAt: row.attachedAt.toISOString() } : null,
    calls: await linkedCalls(activityId),
    providerActivityId: activityId,
  }
}

/** Whether anything is attached, without reading a transcript. */
export async function demoHasTranscript(demo: TranscriptDemo): Promise<boolean> {
  const [row] = await db.select({ id: demoTranscripts.demoId }).from(demoTranscripts).where(eq(demoTranscripts.demoId, demo.id)).limit(1)
  if (row) return true
  const activityId = await pullableActivityId(demo)
  return activityId ? (await linkedCallIds(activityId)).length > 0 : false
}

export type DemoTranscriptText =
  | { source: 'upload'; text: string; sourceName: string | null }
  | { source: 'calls'; text: string; sourceName: null }

/**
 * The attached transcript's text for one AI read: the kept file or paste,
 * else the linked calls read from the provider (thrown provider errors are
 * left to the caller). Null when nothing usable is attached.
 */
export async function demoTranscriptText(demo: TranscriptDemo): Promise<DemoTranscriptText | null> {
  const [row] = await db.select({ body: demoTranscripts.body, fileName: demoTranscripts.fileName })
    .from(demoTranscripts).where(eq(demoTranscripts.demoId, demo.id)).limit(1)
  if (row) return { source: 'upload', text: row.body, sourceName: row.fileName }
  const activityId = await pullableActivityId(demo)
  const calls = activityId ? await loadTranscriptCalls(activityId) : []
  if (calls.length === 0) return null
  return { source: 'calls', text: transcriptText(calls), sourceName: null }
}

/** Keep a file or pasted text as the demo's transcript, replacing one kept before. */
export async function keepDemoTranscript(callerId: string, demoId: string, input: { kind: DemoTranscriptKind; fileName: string | null; text: string }): Promise<void> {
  const values = {
    kind: input.kind,
    fileName: input.kind === 'upload' ? input.fileName : null,
    body: input.text,
    chars: input.text.length,
    attachedBy: callerId,
    attachedAt: new Date(),
  }
  await db.insert(demoTranscripts).values({ demoId, ...values })
    .onConflictDoUpdate({ target: demoTranscripts.demoId, set: values })
}

/** Remove the kept file or paste. Answers whether there was one. */
export async function removeDemoTranscript(demoId: string): Promise<boolean> {
  const removed = await db.delete(demoTranscripts).where(eq(demoTranscripts.demoId, demoId)).returning({ id: demoTranscripts.demoId })
  return removed.length > 0
}
