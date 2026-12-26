import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.627.0',
  date: '2026-12-26',
  highlights: [
    { category: 'improvement', text: 'Admin cards now have the theme\'s dark title bar, including Active and Not active on Integrations, the AI Assistant cards, Event Webhooks, App Health and Calendars' },
    { category: 'improvement', text: 'Card descriptions in Admin use the full width of the card, so cards take less height' },
    { category: 'improvement', text: 'Admin → Integrations → Demo Settings is now Demo Feature, and says at the top what turning Demos on lets people do' },
  ],
}

export default entry
