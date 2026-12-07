// Playbooks → Open-Ended Questions: the base library (v1.548.0). Every install starts with
// these questions, approved, for every product and editable like any other. One an admin
// deletes stays deleted; Add Starter Questions on the page brings the set back in the
// clicker's language (src/client/lib/openQuestionStarter.ts, same questions).

/** An Open-Ended Question of the base library. */
export interface BaseOpenQuestion {
  groupLabel: string
  question: string
}

// Migration 0225 adds them to every install. baseOpenQuestions.test.ts keeps the migration,
// this list and the English starter text in the locale file in step: change them together.
export const DEMO_BASE_OPEN_QUESTIONS: BaseOpenQuestion[] = [
  { groupLabel: 'First reactions', question: 'What stands out the most so far?' },
  { groupLabel: 'First reactions', question: 'Is there anything you would want to change?' },
  { groupLabel: 'Compared with today', question: 'How is this better or worse than what you do today?' },
  { groupLabel: 'Compared with today', question: 'What problem or problems would this solve?' },
  { groupLabel: 'Use and impact', question: 'What could you do with this data?' },
  { groupLabel: 'Use and impact', question: 'How would this impact your team or organization?' },
  { groupLabel: 'Use and impact', question: 'How would you use this feature, and how often?' },
  { groupLabel: 'Use and impact', question: 'What part of this feature aligns most with your priorities?' },
]
