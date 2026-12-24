import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.620.0',
  date: '2026-12-24',
  highlights: [
    { category: 'improvement', text: 'Demo Data now includes sample AI results: the What Changed summary, reviews of lost deals with the notes they came from, and Discovery Check on deals with calls. Reseed Demo Data to add them' },
    { category: 'fix', text: 'Demo Data no longer adds near-copies of four Open-Ended Questions that every install already has' },
  ],
}

export default entry
