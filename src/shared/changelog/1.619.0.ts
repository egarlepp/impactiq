import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.619.0',
  date: '2026-12-24',
  highlights: [
    { category: 'feature', text: 'Discovery Check on a deal: leaders can have the AI read the deal\'s call transcripts and see which discovery topics nobody has asked about yet, which got no clear answer and which were answered, with the call and time of each' },
    { category: 'security', text: 'Discovery Check needs the team\'s leader access to transcripts, never reads private meetings or written notes, and drops a call\'s results as soon as the call may no longer be read' },
  ],
}

export default entry
