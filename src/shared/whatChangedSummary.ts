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

const numbersIn = (s: string): string[] => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '.'))

/**
 * The model's answer, kept only where it can be checked: a sentence must name
 * at least one real finding, and every figure in it must be in the findings it
 * names. Null when nothing survives.
 */
export function parseSummaryAnswer(raw: string, findings: readonly { key: string; message: string }[]): WhatChangedSummarySentence[] | null {
  let parsed: unknown
  try { parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '')) } catch { return null }
  const list = (parsed as { sentences?: unknown } | null)?.sentences
  if (!Array.isArray(list)) return null
  const out: WhatChangedSummarySentence[] = []
  for (const item of list as unknown[]) {
    if (out.length >= SUMMARY_MAX_SENTENCES) break
    const { text, findings: used } = (item ?? {}) as { text?: unknown; findings?: unknown }
    if (typeof text !== 'string' || !text.trim() || !Array.isArray(used)) continue
    const cited = [...new Set(used as unknown[])]
      .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= findings.length)
      .map((n) => findings[n - 1]!)
    if (cited.length === 0) continue
    const known = new Set(cited.flatMap((f) => numbersIn(f.message)))
    if (numbersIn(text).some((n) => !known.has(n))) continue
    out.push({ text: text.trim().slice(0, 400), findings: cited.map((f) => f.key) })
  }
  return out.length > 0 ? out : null
}
