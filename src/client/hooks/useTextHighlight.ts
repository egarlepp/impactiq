import { useEffect, type RefObject } from 'react'
import { searchWords } from '../lib/searchText.js'

// Marks the words a search found inside an element and scrolls to the first
// one. It uses the browser's own highlight registry (styled by
// `::highlight(guide-find)` in index.css), so React's DOM is never touched. A
// browser without it still scrolls.

const NAME = 'guide-find'

function rangesOf(root: HTMLElement, needles: readonly string[]): Range[] {
  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.toLowerCase() ?? ''
    for (const needle of needles) {
      for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
        if (at + needle.length > (node.textContent?.length ?? 0)) break
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + needle.length)
        ranges.push(range)
      }
    }
  }
  return ranges
}

/** `visit` changes on every navigation, so opening the same result again scrolls again. */
export function useTextHighlight(ref: RefObject<HTMLElement | null>, query: string, visit: string, ready: boolean): void {
  useEffect(() => {
    const root = ref.current
    const words = searchWords(query)
    if (!root || !ready || words.length === 0) return
    const phrase = rangesOf(root, [words.join(' ')])
    const ranges = phrase.length > 0 ? phrase : rangesOf(root, words)
    ranges[0]?.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    if (typeof Highlight === 'undefined') return
    CSS.highlights.set(NAME, new Highlight(...ranges))
    return () => { CSS.highlights.delete(NAME) }
  }, [ref, query, visit, ready])
}
