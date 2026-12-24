import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.612.0',
  date: '2026-12-24',
  highlights: [
    { category: 'improvement', text: 'Plan a Demo: each of the four phases has its own color. The phase you are in stands out, finished phases fade, and phases not started have a dashed outline' },
    { category: 'feature', text: 'Admin → Appearance → Theming: each theme picks the phase colors from four sets (Bright, Ocean, Sunset or Match the theme)' },
    { category: 'fix', text: 'Theming: saving the theme in use shows its new colors right away, without reloading the page' },
  ],
}

export default entry
