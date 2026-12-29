import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.637.0',
  date: '2026-12-28',
  highlights: [
    { category: 'feature', text: 'Start Rehearsing, beside Start the Demo: practice a demo with the real presenter view and clock. Nothing is saved, nobody else sees it, and ending it clears everything' },
    { category: 'feature', text: 'Start Rehearsing goes away 30 minutes before the meeting, so you cannot click it by mistake when the customer is about to join' },
    { category: 'fix', text: 'Presenter view: Asked and Told ticks made right after starting a demo stay when you close and reopen the panel' },
  ],
}

export default entry
