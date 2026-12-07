// Add Starter Questions (Playbooks → Open-Ended Questions, v1.543.0): a short
// set of questions to ask while showing something, to get the buyer talking.
// The text lives in the locale files (admin.demo_open_questions.starter.*), so
// they are added in the language of the person who clicks; after that they are
// ordinary rows to edit.

export const OPEN_QUESTION_STARTER: readonly { group: string; questions: readonly string[] }[] = [
  { group: 'reactions', questions: ['stands_out', 'change'] },
  { group: 'compare', questions: ['better_worse', 'problem'] },
  { group: 'use', questions: ['use_data', 'impact', 'use_feature', 'priorities'] },
]

/** The set as rows to send, in the given translator's language. */
export function openQuestionStarterItems(t: (key: string) => string): { groupLabel: string; question: string }[] {
  return OPEN_QUESTION_STARTER.flatMap((g) => g.questions.map((q) => ({
    groupLabel: t(`admin.demo_open_questions.starter.groups.${g.group}`),
    question: t(`admin.demo_open_questions.starter.questions.${q}`),
  })))
}
