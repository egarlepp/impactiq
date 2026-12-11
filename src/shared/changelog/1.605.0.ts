import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.605.0',
  date: '2026-12-11',
  highlights: [
    { category: 'improvement', text: 'Admin → What Changed: checks are grouped by what they catch (Team workload, Deals and demos, Logging and data quality), with the ones that are on listed first in each group.' },
    { category: 'fix', text: 'Admin → What Changed: the "On: n of 6" count and the "types ignored" summary show their numbers instead of a placeholder.' },
  ],
}

export default entry
