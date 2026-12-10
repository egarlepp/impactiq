import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.597.0',
  date: '2026-12-10',
  highlights: [
    { category: 'feature', text: 'New dashboard, Demo Follow-Through (Dashboard → Demos): one list of what is still open after your team’s demos, with overdue follow-ups first' },
    { category: 'feature', text: 'Demo Follow-Through also lists demos waiting for their review and held demos with no call transcript, each linking to the demo' },
    { category: 'improvement', text: 'Demo Follow-Through names a presenter only for that team’s Leaders; Leaders and Team Admins get it by default (Role Management)' },
  ],
}

export default entry
