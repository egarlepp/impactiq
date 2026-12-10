import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.586.0',
  date: '2026-12-10',
  highlights: [
    { category: 'feature', text: 'Use Cases for All products: write a Use Case once in Playbooks and it is told in every demo, right after the opening and first in the script builder' },
    { category: 'improvement', text: 'A prep brief says when the demo\'s planned steps changed after it was written' },
    { category: 'fix', text: 'A scripted demo\'s presenter panels and Use Case list show only the Use Cases picked in the script' },
    { category: 'fix', text: 'The Demo Library shows a scripted Demo Template with each Use Case listed once' },
  ],
}

export default entry
