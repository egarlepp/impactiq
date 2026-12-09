import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.578.0',
  date: '2026-12-09',
  highlights: [
    { category: 'improvement', text: 'Demos: the server now refuses a demo with no company or no deal (an Opportunity, a typed deal name or "No deal yet"), not only the Plan a Demo form' },
    { category: 'improvement', text: 'Plan a Demo: with a CRM connected, the company is always picked from it (an Account at the least, then an Opportunity or "No deal yet"); typed names are only for installs with no CRM' },
    { category: 'improvement', text: 'Plan a Demo: linking an activity to a saved demo happens in the same save, so the deal is checked against that activity\'s record' },
    { category: 'improvement', text: 'Demo Data: every sample demo names its deal, with "No deal yet" where there is no Opportunity' },
  ],
}

export default entry
