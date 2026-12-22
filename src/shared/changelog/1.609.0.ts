import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.609.0',
  date: '2026-12-21',
  highlights: [
    { category: 'feature', text: 'Demo Data: reviewers on your own website\'s list can open the demo leader account from there, with no password. The website decides who has access and until when, and Login History shows each person by name.' },
    { category: 'security', text: 'Demo visitors (access links and website reviewers) can read Playbooks but not add or change anything in them.' },
    { category: 'security', text: 'A session opened with a personal access link now ends when the link expires. Website reviewers are signed out after 8 hours at most.' },
  ],
}

export default entry
