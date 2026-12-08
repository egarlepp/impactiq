import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.572.0',
  date: '2026-12-08',
  highlights: [
    { category: 'improvement', text: 'In the presenter view, Discovery and Stories list each question and story as a numbered row that folds open. A question shows its planned answer from Quick discovery while folded. The questions that speak to the step on screen, and the stories of its use case, open by themselves' },
    { category: 'feature', text: 'Two icon buttons in each panel header: one switches between numbered rows and one at a time (large type, back and next, a numbered index to jump), the other opens or folds every row' },
    { category: 'feature', text: 'Tick Asked on a question and Told on a story. A ticked row dims and its number turns into a check. Ticks are kept in your browser for this run only' },
    { category: 'improvement', text: 'A story always shows Situation, Approach and Result together, in the panels and in the step card\'s Story fold' },
  ],
}

export default entry
