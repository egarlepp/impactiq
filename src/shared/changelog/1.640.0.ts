import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.640.0',
  date: '2026-12-31',
  highlights: [
    { category: 'improvement', text: 'Project links, product imports, activity counts and live refresh work with the new project ids in CriteriaIQ' },
    { category: 'improvement', text: 'Links to CriteriaIQ projects made before this version show as disconnected, so the project can be picked again' },
  ],
}

export default entry
