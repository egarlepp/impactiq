import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.630.1',
  date: '2026-12-26',
  highlights: [
    { category: 'fix', text: 'Attach Rate: Coverage by Rep now lists the reps who own the deals, counts their deals with no SE, and adds up to the totals at the top of the page' },
    { category: 'fix', text: 'Logging Compliance: When Activities Are Entered no longer counts drafts' },
  ],
}

export default entry
