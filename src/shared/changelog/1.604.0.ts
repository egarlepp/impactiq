import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.604.0',
  date: '2026-12-11',
  highlights: [
    { category: 'feature', text: 'What Changed has five more checks: deal gone quiet, drafts piling up, under capacity, demo no-shows and overdue reviews, and logging lag.' },
    { category: 'feature', text: 'Each What Changed check can ignore chosen activity types.' },
    { category: 'improvement', text: 'At most six What Changed checks can be on at once, and Admin warns when you reach that.' },
    { category: 'improvement', text: 'Admin → What Changed shows the allowed range of every field and warns when the comparison window reaches past activity archiving.' },
  ],
}

export default entry
