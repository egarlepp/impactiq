import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.571.0',
  date: '2026-12-08',
  highlights: [
    { category: 'feature', text: 'A demo now runs the script picked on Plan a Demo: the Overview, the run sheet and the presenter view list its Use Cases in your order, without the steps you unticked. A demo with no script runs every approved Use Case, as before' },
    { category: 'improvement', text: 'Wherever a scripted demo lists its steps it says how many Use Cases the script holds, how many minutes it runs over the meeting, and which steps are not in the script' },
    { category: 'improvement', text: 'The prep brief, the presenter\'s Value, Stories and Questions panels, the Demo Library\'s view of a template and the MCP demo tool follow the script too. Demo Data plans some sample demos with a script' },
  ],
}

export default entry
