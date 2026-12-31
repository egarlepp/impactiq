import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.641.0',
  date: '2026-12-31',
  highlights: [
    { category: 'fix', text: 'An admin can delete a nudge rule that someone has dismissed or snoozed; before, the delete failed' },
    { category: 'improvement', text: 'Deleting records and opening linked ones reads less of the database: 74 links between tables that had no index now have one, and 8 duplicate indexes are gone' },
    { category: 'improvement', text: 'New records get time-ordered ids on Postgres 18, which keeps busy tables quicker to write to. Existing records keep the ids they have' },
  ],
}

export default entry
