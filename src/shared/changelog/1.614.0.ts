import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.614.0',
  date: '2026-12-24',
  highlights: [
    { category: 'improvement', text: 'AI suggestions for calendar meetings now read your Guide: "Use This When", the examples and Distinctions, not only the names of your activity types' },
    { category: 'feature', text: 'AI also suggests a Subtype for a calendar meeting when your team uses Subtypes. It shows beside the type on the card and fills in the form' },
    { category: 'fix', text: 'AI can suggest activity types shared from another team, and a type AI picked is no longer labeled as a keyword match on the form' },
  ],
}

export default entry
