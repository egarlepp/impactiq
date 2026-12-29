import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.636.0',
  date: '2026-12-28',
  highlights: [
    { category: 'improvement', text: 'Start Demo opens a new full-screen page: the line you open with, a short checklist before you share your screen, and where your notes go (this page, their own window, or floating on top)' },
    { category: 'improvement', text: 'Presenter view: Demo Walkthrough shows each use case in its own color, with all steps open or only the section you are on, and the bar above the step matches it' },
    { category: 'improvement', text: 'Presenter view: the tools stay hidden until you move the mouse to the right edge or press T, and the step gets the space' },
    { category: 'improvement', text: 'While you present, the app header, notices and pop-ups are hidden and the sidebar folds to icons' },
  ],
}

export default entry
