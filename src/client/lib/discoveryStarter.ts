// Add Starter Questions (Playbooks → Discovery Questions, v1.541.0): a bank of
// open questions to validate fit, value and decision momentum after showing
// something. The text lives in the locale files
// (admin.demo_discovery.starter.*), so the questions are added in the language
// of the person who clicks; after that they are ordinary rows to edit.

export const DISCOVERY_STARTER: readonly { group: string; questions: readonly string[] }[] = [
  { group: 'compare', questions: ['compare_today', 'stop_doing', 'where_break', 'close_to_target'] },
  { group: 'value', questions: ['who_benefits', 'first_metric', 'who_complains', 'most_valuable'] },
  { group: 'buyer', questions: ['whose_goals', 'who_blocks', 'who_champions'] },
  { group: 'integration', questions: ['which_systems', 'data_permissions', 'derisk_first'] },
  { group: 'decision', questions: ['true_at_readout', 'gates', 'who_signs'] },
  { group: 'competition', questions: ['what_else', 'same_criteria'] },
  { group: 'logistics', questions: ['reviews', 'target_date'] },
  { group: 'fast_closes', questions: ['workshop', 'hands_on', 'qualify_out'] },
]

/** The bank as rows to send, in the given translator's language. */
export function discoveryStarterItems(t: (key: string) => string): { groupLabel: string; question: string }[] {
  return DISCOVERY_STARTER.flatMap((g) => g.questions.map((q) => ({
    groupLabel: t(`admin.demo_discovery.starter.groups.${g.group}`),
    question: t(`admin.demo_discovery.starter.questions.${q}`),
  })))
}
