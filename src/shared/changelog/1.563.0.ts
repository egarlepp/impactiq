import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.563.0',
  date: '2026-12-08',
  highlights: [
    { category: 'improvement', text: 'Role Management is redesigned around areas: each role shows All, some or None per area in sidebar order, and a click opens the pages inside. Search, a per-role count and a save bar that shows unsaved changes are new' },
    { category: 'improvement', text: 'Role Management now follows the menus by itself: Demo Library, the Playbooks pages and Attach Rate Fields are shown with the page that opens them, and pages only App Admins can open are one locked line instead of checkboxes that did nothing' },
    { category: 'fix', text: 'Giving a role a dashboard or an Admin page now also shows the Dashboard or Admin link in the sidebar for that role, and removing the last one hides it' },
  ],
}

export default entry
