import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.577.0',
  date: '2026-12-09',
  highlights: [
    { category: 'improvement', text: 'Total ACV on Opportunity ROI, Cost per ACV, Project Costing and Team-of-Teams now shows its split: Influenced Pipeline, Won and Lost, with a stage pill on each deal' },
    { category: 'improvement', text: 'Cancelled and Duplicate deals add no ACV on any dashboard, Attach Rate included (the hours and cost spent on them still count)' },
    { category: 'improvement', text: 'Admin → Sales Stages and Demo Details now call a lost deal "Impacted ACV (Closed Lost)"' },
    { category: 'fix', text: 'Attach Rate no longer calls its ACV "pipeline" when the cohort includes closed deals' },
  ],
}

export default entry
