import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.587.0',
  date: '2026-12-10',
  highlights: [
    { category: 'improvement', text: 'The Pause scheduled jobs card on Admin → Scheduling opens collapsed, showing just the pause button and the Demo Data checkbox; a toggle on the right shows what a pause skips and which jobs keep running' },
    { category: 'fix', text: 'The demo run auto-end job in that card’s list of jobs that keep running now shows its description instead of a raw text key, in every language' },
  ],
}

export default entry
