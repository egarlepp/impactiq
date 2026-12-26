import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.630.0',
  date: '2026-12-26',
  highlights: [
    { category: 'feature', text: 'The Guide has its own search, which opens the section and marks the words you looked for' },
    { category: 'improvement', text: 'The Guide is one page: your team\'s activity types and Distinctions are now in Log Your Week, sections use the full width, and the Next card shows the next section\'s icon' },
    { category: 'improvement', text: 'Search in the header now finds My Settings sections, integrations and AI features by name, and dashboards by the question they answer' },
    { category: 'fix', text: 'A link to API Keys in My Settings now opens that section' },
  ],
}

export default entry
