import { keepCited, parseJsonAnswer } from './citedAnswer.js'

// The AI summary of a week's What Changed findings (v1.617.0): a short
// paragraph that restates the findings and links each sentence to the ones it
// came from. It never says why something happened, and never covers findings
// about a person.

/** Fewer findings than this need no summary. */
export const SUMMARY_MIN_FINDINGS = 2
export const SUMMARY_MAX_SENTENCES = 4

export type SummaryBlockedReason = 'demo_account' | 'demo_data' | 'over_budget' | 'team_over_budget'

export interface WhatChangedSummarySentence {
  text: string
  /** findingKey() of every finding the sentence restates. */
  findings: string[]
}

export interface WhatChangedSummaryView {
  /** Whether a new one can be asked for: AI on for this team and enough findings, and none saved for these findings. */
  canWrite: boolean
  blockedReason: SummaryBlockedReason | null
  summary: {
    sentences: WhatChangedSummarySentence[]
    writtenAt: string
    /** The findings are no longer the ones it was written from (activities logged late). */
    outdated: boolean
  } | null
  /** Findings about a person, which it leaves out. */
  peopleLeftOut: number
}

/** Names one finding within a week, the same on the server and in the panel. */
export function findingKey(a: { code: string; subjectId: string | null; subjectName: string | null }): string {
  return `${a.code}:${a.subjectId ?? a.subjectName ?? ''}`
}

/**
 * The model's answer, kept only where it can be checked: a sentence must name
 * at least one real finding, and every figure in it must be in the findings it
 * names. Null when nothing survives.
 */
export function parseSummaryAnswer(raw: string, findings: readonly { key: string; message: string }[]): WhatChangedSummarySentence[] | null {
  const kept = keepCited(parseJsonAnswer(raw)?.['sentences'], 'findings', findings, { max: SUMMARY_MAX_SENTENCES, chars: 400 })
  return kept.length > 0 ? kept.map((k) => ({ text: k.text, findings: k.keys })) : null
}
