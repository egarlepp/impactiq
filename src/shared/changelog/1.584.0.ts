import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.584.0',
  date: '2026-12-10',
  highlights: [
    { category: 'feature', text: 'Ask During: tie a Discovery Question or an Open-Ended Question to whole Use Cases or single steps in Playbooks (optional)' },
    { category: 'improvement', text: 'The presenter view lists tied questions first under This step, with a link mark, and in the step\'s Ask fold' },
    { category: 'improvement', text: 'On the Run Timeline a tied question marks only its own steps; questions with no tie are still matched by their wording' },
  ],
}

export default entry
