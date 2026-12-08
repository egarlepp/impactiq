import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.560.0',
  date: '2026-12-07',
  highlights: [
    { category: 'fix', text: 'Database updates merged out of order are now applied instead of being skipped on servers that already had a later one' },
    { category: 'improvement', text: 'Each database update is now a single new file, so changes built at the same time no longer clash when they are merged' },
  ],
}

export default entry
