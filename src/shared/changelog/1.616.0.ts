import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.616.0',
  date: '2026-12-24',
  highlights: [
    { category: 'feature', text: 'Draft With AI beside Event description on the activity form writes a short description from your own notes and the AI Note items you kept. Take it, add it below your text or discard it: nothing is saved until you save the activity' },
    { category: 'security', text: 'The draft never reads a private note, or an AI Note written from one, because the description goes to your CRM' },
  ],
}

export default entry
