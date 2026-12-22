import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.610.0',
  date: '2026-12-22',
  highlights: [
    { category: 'security', text: 'Demo Data: personal access links are now off until an App Admin turns them on. Turning them off stops every link and signs out anyone who used one.' },
    { category: 'improvement', text: 'Demo Data: the option to let reviewers in from your own website is hidden unless the server is set up to offer it.' },
    { category: 'improvement', text: 'Demo Data: every card title has an icon.' },
  ],
}

export default entry
