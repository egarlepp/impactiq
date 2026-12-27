import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.632.0',
  date: '2026-12-27',
  highlights: [
    { category: 'improvement', text: 'Demos: grouped by date, the list opens with only Today and This week showing; every other group starts folded' },
    { category: 'improvement', text: 'Demos: Other quarters and no time is now Next quarter, Later quarters, Past quarters and No meeting time, and every quarter is split by month and year' },
    { category: 'improvement', text: 'Demos: reviewed demos older than last quarter stay in the list, under Past quarters' },
  ],
}

export default entry
