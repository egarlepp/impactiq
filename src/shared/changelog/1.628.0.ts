import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.628.0',
  date: '2026-12-26',
  highlights: [
    { category: 'feature', text: "New 1:1 Prep page (Dashboard, Manager): pick a person on your team and see what to raise first, then their workload, open deals, demos and skills in one place" },
    { category: 'security', text: "Only the leaders of that person's own team and App Admins can open it, never the person. Turn it on or off per role in Role Management" },
  ],
}

export default entry
