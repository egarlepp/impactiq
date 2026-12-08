import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.562.0',
  date: '2026-12-08',
  highlights: [
    { category: 'improvement', text: 'Products moved from Admin → Workplace to Playbooks, in a new Products section with Documentation Sources. Anyone with the Playbooks page can manage them, and the section stays available while Demos is off' },
    { category: 'improvement', text: 'Playbooks pages show their description across the full width, without repeating the page title shown in the header' },
    { category: 'fix', text: 'Open Products, and the activity links on Activity Health and CRM Sync, now open without reloading the whole app; the activity links also open the right activity' },
    { category: 'fix', text: 'The "View rule" link on a suggested meeting opens Keyword Rules instead of a page that was not found' },
  ],
}

export default entry
