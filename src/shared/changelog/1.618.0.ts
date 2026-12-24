import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.618.0',
  date: '2026-12-24',
  highlights: [
    { category: 'feature', text: 'Review With AI on the Closed Lost dashboard reads what your team wrote down about a lost deal and lists why it was lost, the concerns raised and what was left open. Every point links to its source, and it says so when nothing states the reason' },
    { category: 'security', text: 'The review never reads private notes, private meetings or drafts, and its points disappear when the note behind them is made private' },
  ],
}

export default entry
