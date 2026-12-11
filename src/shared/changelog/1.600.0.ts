import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.600.0',
  date: '2026-12-10',
  highlights: [
    { category: 'feature', text: 'New dashboard, Product Fit and Revenue (Dashboard → Products): per product, SE hours, Influenced Pipeline, Impacted ACV and Closed Lost' },
    { category: 'feature', text: 'With Demos on, Product Fit and Revenue also shows each product’s demos held, Fit and Gap share and the competitor raised most often' },
    { category: 'improvement', text: 'Product Fit and Revenue is team level only: it names no one, and Leaders and Team Admins get it by default (Role Management)' },
  ],
}

export default entry
