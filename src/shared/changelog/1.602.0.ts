import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.602.0',
  date: '2026-12-11',
  highlights: [
    { category: 'feature', text: 'New dashboard, SE Engagement and Win Rate (Dashboard → Revenue): win rate, Impacted ACV and Closed Lost for closed deals with and without SE activity' },
    { category: 'feature', text: 'SE Engagement and Win Rate also breaks closed deals down by SE hours on the deal and by fiscal quarter' },
    { category: 'improvement', text: 'SE Engagement and Win Rate is team level only and says on the page that the gap is not proof of cause; Leaders and Team Admins get it by default (Role Management)' },
    { category: 'improvement', text: 'Demo Data adds closed deals with no SE activity, so the new dashboard has both sides to compare' },
  ],
}

export default entry
