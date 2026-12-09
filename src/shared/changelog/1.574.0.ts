import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.574.0',
  date: '2026-12-09',
  highlights: [
    { category: 'improvement', text: 'Plan a Demo: a new plan opens step 1 only, and a saved demo opens its first unfinished step' },
    { category: 'feature', text: 'Plan a Demo: company and deal are required, with "No deal yet". An icon button switches between picking them from your CRM and typing the names. "Who is this for?" is gone' },
    { category: 'feature', text: 'Plan a Demo: the Outlook meeting list shows every meeting with its activity type; only demo-type meetings can be picked, and the pick fills the activity card' },
    { category: 'feature', text: 'Plan a Demo: New activity creates the demo activity in a drawer without leaving the plan. It is saved only when you save the demo' },
  ],
}

export default entry
