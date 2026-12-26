// Text matching for the header's global search and the Guide's own search, so
// the same words find the same things in both.

export interface Searchable {
  label: string
  /** The second line, e.g. the menu group. Searched too. */
  detail?: string | undefined
  /** Text behind the item. When only this matches, the words around the match become the detail. */
  texts?: readonly (string | null | undefined)[]
}

const SNIPPET_RADIUS = 40

export function searchWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean)
}

/** Markdown and line breaks flattened to one line of plain text. */
export function plainText(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cut(plain: string, at: number, length: number): string {
  const start = Math.max(0, at - SNIPPET_RADIUS)
  const end = Math.min(plain.length, at + length + SNIPPET_RADIUS)
  return `${start > 0 ? '…' : ''}${plain.slice(start, end).trim()}${end < plain.length ? '…' : ''}`
}

/**
 * The items that hold every word of the query, best first: the name, then the name with its second line, then the exact
 * phrase in the text, then the words anywhere in it. Items that match equally well keep their order. `inText` says the
 * match is in the text only.
 */
export function findMatches<T extends Searchable>(items: readonly T[], query: string): (T & { inText: boolean })[] {
  const words = searchWords(query)
  if (words.length === 0) return []
  const phrase = words.join(' ')
  const holdsAll = (text: string) => words.every((w) => text.includes(w))
  const ranked: { rank: number; item: T & { inText: boolean } }[] = []
  for (const item of items) {
    const label = item.label.toLowerCase()
    if (holdsAll(label)) { ranked.push({ rank: 0, item: { ...item, inText: false } }); continue }
    if (holdsAll(`${label} ${item.detail?.toLowerCase() ?? ''}`)) { ranked.push({ rank: 1, item: { ...item, inText: false } }); continue }
    const texts = (item.texts ?? []).flatMap((x) => (x?.trim() ? [plainText(x)] : []))
    const phraseText = texts.find((x) => x.toLowerCase().includes(phrase))
    if (phraseText) {
      const detail = cut(phraseText, phraseText.toLowerCase().indexOf(phrase), phrase.length)
      ranked.push({ rank: 2, item: { ...item, detail, inText: true } })
      continue
    }
    if (!holdsAll([label, ...texts].join(' ').toLowerCase())) continue
    // Show the longest word that is in the text; it says more than a short one.
    const word = [...words].sort((a, b) => b.length - a.length).find((w) => texts.some((x) => x.toLowerCase().includes(w)))
    const wordText = word && texts.find((x) => x.toLowerCase().includes(word))
    if (!word || !wordText) continue
    ranked.push({ rank: 3, item: { ...item, detail: cut(wordText, wordText.toLowerCase().indexOf(word), word.length), inText: true } })
  }
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.item)
}
