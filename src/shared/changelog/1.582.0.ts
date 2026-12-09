import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.582.0',
  date: '2026-12-09',
  highlights: [
    { category: 'feature', text: 'Demo Review: say whether the demo was Completed, a No-Show or Cancelled; a Completed demo also gets a Technical Assessment and a Technical Sentiment, picked as chips from Playbooks → After The Demo or written in' },
    { category: 'improvement', text: 'Next Step is now a dropdown with icons from the After The Demo list, with your own wording as a write-in; follow-ups can be added from the Follow-Ups list too' },
    { category: 'feature', text: 'New Follow-ups card beside a demo: progress, then what is overdue, upcoming and done, with ticks and a quick add' },
    { category: 'improvement', text: 'The Reviewed pill shows the assessment and sentiment; the Demos dashboard charts dispositions, assessments and sentiments by what they count as' },
  ],
}

export default entry
