import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.568.0',
  date: '2026-12-08',
  highlights: [
    { category: 'feature', text: 'The presenter view now carries the script on the step: the value statements, stories and open-ended questions the step\'s Use Case picked in Playbooks open as Value, Story and Ask folds on the step card. They start closed' },
    { category: 'improvement', text: 'Presenting a demo looks like a delivery mode: the view sits on a dark stage in the theme color, with a larger clock that also says how much time is left or how far over' },
    { category: 'improvement', text: 'Notes for this step fold away and show their first line while closed (N still opens and focuses them). The clock bar no longer lets a strip of the step show above it while scrolling' },
  ],
}

export default entry
