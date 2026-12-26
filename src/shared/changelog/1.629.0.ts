import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.629.0',
  date: '2026-12-26',
  highlights: [
    { category: 'improvement', text: 'On a phone, the Admin and Playbooks menus fold into one bar that names the open page: tap it to see the whole menu, and the page gets the full width of the screen' },
    { category: 'fix', text: 'Admin → User Management shows people\'s names again in windows too narrow for the whole list, which now scrolls sideways' },
    { category: 'fix', text: 'Admin tables and rows that ran off the edge of a phone screen now wrap or scroll' },
  ],
}

export default entry
