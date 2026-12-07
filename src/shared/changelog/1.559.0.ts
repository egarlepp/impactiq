import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.559.0',
  date: '2026-12-07',
  highlights: [
    { category: 'improvement', text: 'Each release now has its own changelog file, so changes built at the same time no longer clash when they are merged' },
    { category: 'fix', text: 'App Updates: a release merged after a newer-numbered one is now reported as an update instead of being missed' },
  ],
}

export default entry
