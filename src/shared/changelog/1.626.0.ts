import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.626.0',
  date: '2026-12-26',
  highlights: [
    { category: 'feature', text: 'Every dashboard has an info icon beside its title. It says which question the dashboard answers, where its figures come from and where they are set up, with a link to each setup page you can open. If your role can\'t open one, it says to ask an admin.' },
    { category: 'feature', text: 'Five cards have their own info icon because their figures come from somewhere else than the rest of the page: When Activities Are Entered, Coverage by Rep, SE Credit, By Person on Demos, and Competitors Raised.' },
    { category: 'fix', text: 'On phones, the row with the dashboard picker no longer runs off the screen or overlaps itself. It wraps onto a second line.' },
  ],
}

export default entry
