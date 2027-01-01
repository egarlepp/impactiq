import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.641.1',
  date: '2027-01-01',
  highlights: [
    { category: 'security', text: 'Updated a file-matching library (glob) that comes with the error tracking package, clearing two published security advisories' },
  ],
}

export default entry
