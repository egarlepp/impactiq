import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.621.1',
  date: '2026-12-24',
  highlights: [
    { category: 'fix', text: 'Card title bars are all the same height now, with or without a button. Only today on Activities is taller' },
    { category: 'improvement', text: 'A card\'s description sits just under its title bar instead of on a second line inside it' },
  ],
}

export default entry
