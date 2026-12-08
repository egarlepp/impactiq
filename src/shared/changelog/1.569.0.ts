import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.569.0',
  date: '2026-12-08',
  highlights: [
    { category: 'feature', text: 'The presenter view has an icon dock on the right edge: Rescue Me, Objections, Competitors, Discovery, Value, Stories and Questions. A panel opens over the step and closes with its X or Esc; Pin keeps it in a column beside the step, which is only there while something is pinned. Rescue Me and Discovery start pinned, and your pins are remembered in the browser' },
    { category: 'feature', text: 'A Run timeline above the step shows how far the demo is, with a dot for each step change and each pause; open it to compare the plan with what happened' },
    { category: 'feature', text: 'On the call lists the customer\'s people and partners in the presenter view: untick anyone who did not join, and open the card for each persona\'s goals, context and frustrations' },
    { category: 'feature', text: 'With 10 and then 5 minutes left, the presenter view\'s frame turns amber, then red, and a line says what is still to show. The floating window\'s border matches' },
  ],
}

export default entry
