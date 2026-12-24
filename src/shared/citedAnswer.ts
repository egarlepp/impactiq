// Checks an AI answer that has to say where each statement came from
// (v1.617.0 What Changed summary, v1.618.0 Closed Lost review). The prompt
// numbers its sources from 1; a statement is kept only when it names at least
// one real source and every figure in it is in the sources it names.

export interface CitedText { text: string; keys: string[] }

// "3,5" and "3.5" are the same figure, and so are "03" and "3".
const numbersIn = (s: string): string[] =>
  (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '.').replace(/^0+(?=\d)/, ''))

/** Whether every figure in `text` is somewhere in `source`. */
export function figuresHeld(text: string, source: string): boolean {
  const known = new Set(numbersIn(source))
  return numbersIn(text).every((n) => known.has(n))
}

/** The JSON object in a model's answer, with or without a code fence; null when it isn't one. */
export function parseJsonAnswer(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, ''))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  } catch { return null }
}

/** The statements in `list` that hold up; `field` is where each one lists its source numbers. */
export function keepCited(
  list: unknown, field: string, sources: readonly { key: string; message: string }[], limits: { max: number; chars: number },
): CitedText[] {
  if (!Array.isArray(list)) return []
  const out: CitedText[] = []
  for (const item of list as unknown[]) {
    if (out.length >= limits.max) break
    const o = (item ?? {}) as Record<string, unknown>
    const text = o['text']
    const used = o[field]
    if (typeof text !== 'string' || !text.trim() || !Array.isArray(used)) continue
    const cited = [...new Set(used as unknown[])]
      .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= sources.length)
      .map((n) => sources[n - 1]!)
    if (cited.length === 0) continue
    const known = new Set(cited.flatMap((s) => numbersIn(s.message)))
    if (numbersIn(text).some((n) => !known.has(n))) continue
    out.push({ text: text.trim().slice(0, limits.chars), keys: cited.map((s) => s.key) })
  }
  return out
}
