import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.631.0',
  date: '2026-12-27',
  highlights: [
    { category: 'improvement', text: 'Guide: a banner with the section\'s icon and name stays at the top while you read, with an icon for each page in the section to go straight to it' },
    { category: 'improvement', text: 'Guide: each section in the menu has its own icon' },
    { category: 'fix', text: 'Guide: Planning a demo now calls the Admin page by its current name, Demo Feature' },
  ],
}

export default entry
