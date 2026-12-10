import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.589.0',
  date: '2026-12-10',
  highlights: [
    { category: 'improvement', text: 'Admin → Integrations: Active cards and their group header have a green left edge, Not active ones a gray edge' },
    { category: 'improvement', text: 'A collapsed integration card’s description runs the full width and stops at 2 lines, so collapsed cards are shorter; hover or expand to read all of it' },
  ],
}

export default entry
