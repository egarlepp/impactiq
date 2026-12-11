import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.603.0',
  date: '2026-12-11',
  highlights: [
    { category: 'improvement', text: 'Inside a dashboard, What Changed now opens from an icon at the top of the dashboard list and shows under the page header, closed by default, instead of sitting among that dashboard\'s filters' },
    { category: 'improvement', text: 'The What Changed icon shows a red or amber dot when there is something to look at, and What Changed says when the Products filter narrows it' },
  ],
}

export default entry
