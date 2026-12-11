import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.601.0',
  date: '2026-12-11',
  highlights: [
    { category: 'feature', text: 'New dashboard, Pipeline Coverage Gaps (Dashboard → Coverage): the open deals with no SE activity, the ones that went quiet for 30 days and the gaps closing within 30 days' },
    { category: 'feature', text: 'Pipeline Coverage Gaps also shows the gaps by Sales Stage and how long open deals waited for their first SE activity' },
    { category: 'improvement', text: 'Pipeline Coverage Gaps lists the deals of the reps a team covers (Sales Team Alignment) and names deals and reps only; Leaders and Team Admins get it by default (Role Management)' },
  ],
}

export default entry
