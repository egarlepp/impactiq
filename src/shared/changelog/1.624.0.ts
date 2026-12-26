import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.624.0',
  date: '2026-12-26',
  highlights: [
    { category: 'improvement', text: 'Skill Gaps on AI Assessment Scores now counts the weak skills with nothing in Playbooks. Click the count to see only those, or Show All for every weak skill' },
    { category: 'improvement', text: 'Skill Coverage is no longer a separate card on Playbooks, Products, since Skill Gaps shows the same thing in one place' },
  ],
}

export default entry
