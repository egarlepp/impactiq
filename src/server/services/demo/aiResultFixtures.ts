import type { activities, activityNotes } from '../../../../drizzle/schema.js'
import type { ChecklistEntry, DiscoveryFind, DiscoveryTopic } from '../../../shared/dealDiscovery.js'
import type { LostReviewPoint, LostReviewPoints } from '../../../shared/closedLostAi.js'
import type { WhatChangedSummarySentence } from '../../../shared/whatChangedSummary.js'
import { detectAnomalies, type Anomaly } from '../dashboards/anomalies.js'
import { saveSampleLostReview } from '../dashboards/closedLostAi.js'
import { saveSampleDiscovery } from '../dashboards/dealDiscovery.js'
import { saveSampleSummary } from '../dashboards/whatChangedSummary.js'
import type { DemoScoreTarget } from './assessmentFixtures.js'
import { DEMO_GONG_MODEL, scriptKindFor, type ScriptKind } from './gongFixtures.js'

// Demo Data for the AI results saved on the dashboards (v1.620.0): the reviews
// on Closed Lost: Needs Review, the Discovery Check on a deal and the What
// Changed summary. The demo team never calls an AI provider, so without these
// the three features would only show a grayed-out button. Every text here
// follows the rules the real ones follow: it restates its sources, adds no
// cause and says nothing about a person on the team. All of it hangs off the
// demo team, so Remove takes it away.

// ── Closed Lost reviews ──────────────────────────────────────────────

/** `notes` are written on the deal's activities, oldest first; a point names the notes it came from. */
interface LostPoint { text: string; notes: number[] }
export interface LostDealFixture { oppId: string; notes: string[]; stated: LostPoint[]; concerns: LostPoint[]; open: LostPoint[] }

export const LOST_DEAL_FIXTURES: LostDealFixture[] = [
  {
    // India Pharma Analytics
    oppId: 'demo-opp-008',
    notes: [
      'First working session with their data team. They need reports split by study and by site. I promised a sample report built that way.',
      'They are testing another analytics vendor at the same time, one that already has signed audit reports. Our export covers the data but not an electronic signature, and their quality lead sees that as a gap.',
      'Call with the sponsor: they are going with the other vendor. The reason they gave is the signed audit report, which they need before their next inspection. They said price was not the issue.',
    ],
    stated: [
      { text: 'They chose another vendor for its signed audit report, which they need before their next inspection.', notes: [2] },
      { text: 'The sponsor said price was not the issue.', notes: [2] },
    ],
    concerns: [
      { text: 'The export covers the data but not an electronic signature, which their quality lead saw as a gap.', notes: [1] },
      { text: 'Another analytics vendor was being tested at the same time.', notes: [1] },
    ],
    open: [{ text: 'A sample report split by study and by site was promised, and nothing records that it was sent.', notes: [0] }],
  },
  {
    // Hotel Co Mobile Rollout
    oppId: 'demo-opp-010',
    notes: [
      'Walked the front desk leads through the mobile app. They liked the task list. Their big question was offline use: several properties lose signal in the basement and service areas.',
      'Follow-up with their IT team. They want the app on shared tablets, with staff signing in and out at each shift change, and our sign-in is per device. They also asked for a written rollout plan for each property.',
      'They stopped the project. Their IT budget is frozen after a reorganization, so nothing new starts this year. They said it was not about the product.',
    ],
    stated: [{ text: 'They stopped the project because their IT budget is frozen after a reorganization, not because of the product.', notes: [2] }],
    concerns: [
      { text: 'Several properties lose signal in the basement and service areas, so offline use was their big question.', notes: [0] },
      { text: 'They want shared tablets with a sign-in at each shift change, while the app signs in per device.', notes: [1] },
    ],
    open: [{ text: 'They asked for a written rollout plan for each property, and nothing records that it was sent.', notes: [1] }],
  },
  {
    // Golf Bank Mobile Pilot: nothing says why it was cancelled, and the review says so.
    oppId: 'demo-opp-019',
    notes: [
      'Pilot scope agreed: two branches for six weeks. Their security team wants to review the mobile app before any device goes live, and asked for the latest penetration test report.',
      'The sponsor cancelled the pilot by email and gave no reason. The security review of the app had not finished.',
    ],
    stated: [],
    concerns: [
      { text: 'Their security team wanted to review the mobile app before any device went live.', notes: [0] },
      { text: 'That review had not finished when the pilot was cancelled.', notes: [1] },
    ],
    open: [{ text: 'Their security team asked for the latest penetration test report, and nothing records that it was sent.', notes: [0] }],
  },
  // Juliet Energy Platform (duplicate) is left without a review, so the list shows both states.
]

export interface LostDealNote { oppId: string; n: number; row: typeof activityNotes.$inferInsert }

/** The lost deals' notes, spread over the activities a leader can read, each by the activity's owner. None for a deal closed before the generated weeks. */
export function buildLostDealNotes(rows: Array<typeof activities.$inferInsert>, insertedIds: string[], now: Date): LostDealNote[] {
  return LOST_DEAL_FIXTURES.flatMap(({ oppId, notes }) => {
    const onDeal = rows
      .flatMap((row, i) => (insertedIds[i] && row.crmWhatId === oppId && row.status === 'submitted' && !row.isPrivateMeeting && !row.isArchived
        ? [{ id: insertedIds[i], userId: row.userId, end: row.endDatetime as Date, closeDate: row.oppCloseDate }] : []))
      .sort((a, b) => a.end.getTime() - b.end.getTime())
    if (onDeal.length === 0) return []
    // The story ends when the deal does. With few weeks generated, only later meetings may exist.
    const beforeClose = onDeal.filter((a) => a.closeDate && a.end.toISOString().slice(0, 10) <= a.closeDate)
    const on = beforeClose.length > 0 ? beforeClose : onDeal
    return notes.map((body, n) => {
      const act = on[Math.round((n * (on.length - 1)) / (notes.length - 1))]!
      const at = new Date(Math.min(act.end.getTime() + (30 + n) * 60_000, now.getTime()))
      return { oppId, n, row: { activityId: act.id, body, createdBy: act.userId, createdAt: at, updatedAt: at, meddpicc: {}, isPrivate: false } }
    })
  })
}

// ── Discovery Check ──────────────────────────────────────────────────

/** What a sample call covers: the transcript line (SCRIPTS, gongFixtures.ts) and what was learned there. */
interface SampleFind { line: number; answered: boolean; text: string }
interface SampleCallFinds { topics: Partial<Record<DiscoveryTopic, SampleFind>>; questions: Record<string, SampleFind> }

// Competition and most of the questions never come up, so every deal still
// has something nobody asked about.
export const DISCOVERY_FINDS: Record<ScriptKind, SampleCallFinds> = {
  discovery: {
    topics: {
      identified_pain: { line: 3, answered: true, text: 'Two people spend half their week keeping the in-house tool running, and audit season is painful.' },
      decision_criteria: { line: 4, answered: true, text: 'Single sign-on and an audit trail they can export are not negotiable.' },
      economic_buyer: { line: 8, answered: true, text: 'Their VP of Operations signs off.' },
      paper_process: { line: 8, answered: true, text: 'Procurement runs a standard security review first, usually four to six weeks.' },
    },
    questions: {
      'What problem or problems would this solve?': { line: 3, answered: true, text: 'The upkeep of a tool they built in-house, which takes two people half their week.' },
    },
  },
  demo: {
    topics: {
      decision_criteria: { line: 9, answered: true, text: 'Single sign-on with their groups, the audit export, and EU data staying in place.' },
      champion: { line: 11, answered: true, text: 'Their main contact will take it to the VP if those three pass.' },
    },
    questions: {
      'Is there anything you would want to change?': { line: 7, answered: true, text: 'Streaming the audit export would suit them better, though a scheduled one is fine to start.' },
      'How would you use this feature, and how often?': { line: 1, answered: false, text: 'Their admins would be the main users; how often was not said.' },
    },
  },
  eval: {
    topics: {
      decision_process: { line: 11, answered: true, text: 'The results go to their steering committee at the end of the month.' },
      paper_process: { line: 9, answered: true, text: 'Their security team asked for the penetration test report.' },
    },
    questions: {
      'What stands out the most so far?': { line: 1, answered: true, text: 'Single sign-on and role mapping went smoothly, and the team liked the audit view.' },
    },
  },
  exec: {
    topics: {
      metrics: { line: 3, answered: true, text: "About two people's time goes into the current tool, and that is the number their CFO will look at." },
      economic_buyer: { line: 3, answered: false, text: 'The CFO will look at the cost figure; who approves the purchase was not said.' },
      decision_process: { line: 8, answered: true, text: 'They want a decision this quarter, with the rollout in place before the spring audit.' },
    },
    questions: {},
  },
  check_in: {
    topics: {
      identified_pain: { line: 3, answered: true, text: 'The second team still imports data by hand, and the mapping template confused a few people.' },
    },
    questions: {},
  },
}

// ── What Changed summary ─────────────────────────────────────────────

const list = (parts: string[]): string =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`

// One sentence per kind of finding, with the findings' own names and figures.
const SENTENCES: Record<string, (found: Anomaly['params'][]) => string> = {
  account_burn_spike: (f) => `Last week, work on ${list(f.map((p) => `${p['name']} reached ${p['hours']}h (${p['ratio']}× its usual ${p['average']}h)`))}.`,
  activity_type_surge: (f) => `${list(f.map((p) => `${p['name']} rose to ${p['hours']}h against a usual ${p['average']}h`))}.`,
  activity_type_collapse: (f) => `${list(f.map((p) => `${p['name']} fell to ${p['hours']}h from a usual ${p['average']}h`))}.`,
  unlinked_spike: (f) => `${f[0]!['count']} of ${f[0]!['total']} activities had no CRM link.`,
  sync_failures: (f) => `${f[0]!['count']} activities failed to sync to the CRM.`,
  deal_gone_quiet: (f) => `Nothing was logged last week on ${list(f.map((p) => String(p['name'])))}.`,
}
const SAMPLE_SENTENCES = 3

export function sampleSummarySentences(anomalies: readonly Anomaly[], keys: readonly string[]): WhatChangedSummarySentence[] {
  const byCode = new Map<string, number[]>()
  anomalies.forEach((a, i) => { if (SENTENCES[a.code]) byCode.set(a.code, [...(byCode.get(a.code) ?? []), i]) })
  return [...byCode].slice(0, SAMPLE_SENTENCES).map(([code, at]) => ({
    text: SENTENCES[code]!(at.map((i) => anomalies[i]!.params)),
    findings: at.map((i) => keys[i]!),
  }))
}

// ── Seeding ──────────────────────────────────────────────────────────

export interface DemoAiResultsInput {
  teamId: string
  adminUserId: string
  now: Date
  evalWork: string
  lostNotes: { oppId: string; n: number; noteId: string }[]
  oppIds: string[]
  /** Activities with a sample call linked, with the start of each transcript line. */
  linkedCalls: DemoScoreTarget[]
}

/** Call after everything the results are written from is in place. */
export async function seedDemoAiResults(input: DemoAiResultsInput): Promise<void> {
  const { teamId, adminUserId, now } = input

  for (const deal of LOST_DEAL_FIXTURES) {
    const noteIds = new Map(input.lostNotes.filter((x) => x.oppId === deal.oppId).map((x) => [x.n, x.noteId]))
    if (noteIds.size === 0) continue
    const points = (from: LostPoint[]): LostReviewPoint[] => from.map((p) => ({ text: p.text, sources: p.notes.map((n) => `note:${noteIds.get(n)!}`) }))
    const review: LostReviewPoints = { stated: points(deal.stated), concerns: points(deal.concerns), open: points(deal.open) }
    await saveSampleLostReview(teamId, deal.oppId, review, { model: DEMO_GONG_MODEL, writtenBy: adminUserId, writtenAt: now })
  }

  const callById = new Map(input.linkedCalls.map((c) => [c.callId, c]))
  const findIn = (callId: string, entry: ChecklistEntry): DiscoveryFind | null => {
    const call = callById.get(callId)
    if (!call) return null
    const finds = DISCOVERY_FINDS[scriptKindFor(call.typeName, input.evalWork)]
    const find = entry.topic ? finds.topics[entry.topic] : finds.questions[entry.question ?? '']
    return find ? { startMs: call.citeMs[find.line]!, answered: find.answered, text: find.text } : null
  }
  for (const oppId of input.oppIds) await saveSampleDiscovery(teamId, oppId, findIn, { readBy: adminUserId, readAt: now })

  await saveSampleSummary(
    teamId,
    await detectAnomalies({ teamIds: [teamId], productCond: null }),
    (anomalies, findings) => sampleSummarySentences(anomalies, findings.map((f) => f.key)),
    { model: DEMO_GONG_MODEL, writtenBy: adminUserId, writtenAt: now },
  )
}
