import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.639.0',
  date: '2026-12-29',
  highlights: [
    { category: 'improvement', text: 'An open dashboard now has its name in a taller bar that matches the card title bars, with a bigger name, its icon and the question it answers' },
    { category: 'improvement', text: 'The timezone on a dashboard is now a clock icon in the far right corner of that bar: hover over it or tap it to read the timezone' },
    { category: 'fix', text: 'On a phone, a long dashboard name no longer pushes the buttons next to it off their row' },
  ],
}

export default entry
