import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.595.0',
  date: '2026-12-10',
  highlights: [
    { category: 'improvement', text: 'Playbooks: the Products group now sits right under the Setup Guide, since a published product is the first thing a demo needs' },
    { category: 'improvement', text: 'Every Playbooks page opens with a Used in strip: where its content shows up in a demo, whether the Setup Guide counts it as required, recommended, optional or starter content, and a link back to the guide' },
  ],
}

export default entry
