import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.639.1',
  date: '2026-12-30',
  highlights: [
    { category: 'security', text: 'Updated the minimatch package to fix a published vulnerability that could tie up the processor (GHSA-p9q2-3w37-w9wr)' },
  ],
}

export default entry
