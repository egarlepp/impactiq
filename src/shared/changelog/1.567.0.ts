import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.567.0',
  date: '2026-12-08',
  highlights: [
    { category: 'improvement', text: 'A demo\'s steps now sit under their Use Case, with its goal, wherever they are listed: the plan on Overview, the run sheet, the Run Timeline on Plan a Demo and the presenter view. Steps in no Use Case are listed as Other steps' },
    { category: 'improvement', text: 'The presenter view names the current step\'s Use Case beside the step number. The steps a demo runs and their order are unchanged' },
  ],
}

export default entry
