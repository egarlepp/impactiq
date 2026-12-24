import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.622.0',
  date: '2026-12-24',
  highlights: [
    { category: 'feature', text: '1:1 Prep: click a name under By Person on AI Assessment Scores to see what to praise and what to work on with that person. Only for leaders of their team, never the person' },
    { category: 'feature', text: 'Skill Coverage on Playbooks → Products: the team\'s weak skills and whether there is Playbooks content to practice each one with' },
    { category: 'feature', text: 'A Skill slipped check for What Changed: one line when a skill the team is scored on dropped last week. Off until you turn it on, and shown only to people who can see assessment scores' },
    { category: 'improvement', text: 'Role Management has a row for 1:1 Prep and one for Skill Coverage. Reseed Demo Data to see samples of all three' },
  ],
}

export default entry
