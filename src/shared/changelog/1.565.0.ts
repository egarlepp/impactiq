import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.565.0',
  date: '2026-12-08',
  highlights: [
    { category: 'improvement', text: 'A demo left Live ends on its own 2 hours after its meeting\'s scheduled end. A demo with no meeting time, or one started late, counts the meeting from when Start Demo was clicked' },
    { category: 'improvement', text: 'When ImpactIQ ends a demo on its own (left live or paused too long), the time presented counts at most the meeting\'s length, on the Review, in the wrap-up and on the Demos dashboard' },
    { category: 'improvement', text: 'The Review note, the Ended automatically icon and the Audit Log say which limit ended the demo' },
  ],
}

export default entry
