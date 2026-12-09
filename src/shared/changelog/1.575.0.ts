import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.575.0',
  date: '2026-12-09',
  highlights: [
    { category: 'feature', text: 'Admin → Sales Stages: line up each CRM sales stage as Pipeline, Closed Won, Closed Lost, Cancelled or Duplicate. Cancelled and Duplicate deals are never counted or shown' },
    { category: 'improvement', text: 'Influenced Pipeline (open deals) and Impacted ACV (Closed Won) are now kept apart everywhere: the weekly ACV Impact tiles, the week bar, Demos and Demo Details, and Team-of-Teams Biggest Impact' },
    { category: 'improvement', text: 'Closed Lost ACV is shown as its own line on the ACV Impact tiles, the Demos cards and the User Leaderboard (new Lost column)' },
    { category: 'fix', text: 'Corrected translations that called Impacted ACV "influenced" in some languages' },
  ],
}

export default entry
