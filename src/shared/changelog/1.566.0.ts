import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.566.0',
  date: '2026-12-08',
  highlights: [
    { category: 'feature', text: 'Role Management marks any level that differs from what a new install gives the role with a dot, and the role then shows Reset to default. Reset only changes the page; nothing is saved until you click Save' },
    { category: 'improvement', text: 'While Demos is off, Role Management no longer lists the Demos page or the Demos dashboards. Their levels are kept for when Demos is turned on' },
  ],
}

export default entry
