import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.570.0',
  date: '2026-12-08',
  highlights: [
    { category: 'feature', text: 'Plan a Demo has a fourth phase, Deliver The Demo, with a script builder: the approved Use Cases of your products on the left, your script on the right. Drag a Use Case across or press Add, and reorder by dragging or with the arrows. The script starts empty, and an empty script changes nothing' },
    { category: 'feature', text: 'The (i) on a Use Case opens what it covers in a drawer on the side: goal, success signal, outcomes, value statements, steps, stories and questions. For a Use Case in your script, untick a step there to leave it out' },
    { category: 'feature', text: 'Add recommended adds the Use Cases that serve the pain or an outcome picked in Shape The Demo. The Run Timeline follows every change and shows the minutes over when the script is longer than the meeting' },
    { category: 'improvement', text: 'A Demo Template keeps the script. For now the script shapes the Run Timeline on Plan a Demo; the presenter view and run sheet follow it in the next release' },
  ],
}

export default entry
