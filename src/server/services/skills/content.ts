import { inArray, isNotNull } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  aiAssessmentCriteria, demoDiscoveryQuestions, demoObjections, demoOpenQuestions, demoStories, demoValueStatements,
} from '../../../../drizzle/schema.js'
import { matchSkillContent, type SkillContentCounts, type SkillContentItem } from '../../../shared/skillGaps.js'
import { isDemosEnabled } from '../demos/settings.js'

// The Playbooks content that fits a skill (src/shared/skillGaps.ts): approved
// items across the install, matched by words. No AI call.

async function approvedSkillContent(): Promise<SkillContentItem[]> {
  const [open, discovery, values, stories, objections] = await Promise.all([
    db.select({ a: demoOpenQuestions.question, b: demoOpenQuestions.groupLabel }).from(demoOpenQuestions).where(isNotNull(demoOpenQuestions.approvedAt)),
    db.select({ a: demoDiscoveryQuestions.question, b: demoDiscoveryQuestions.groupLabel }).from(demoDiscoveryQuestions).where(isNotNull(demoDiscoveryQuestions.approvedAt)),
    db.select({ a: demoValueStatements.statement }).from(demoValueStatements).where(isNotNull(demoValueStatements.approvedAt)),
    db.select({ a: demoStories.title, b: demoStories.situation, c: demoStories.result }).from(demoStories).where(isNotNull(demoStories.approvedAt)),
    db.select({ a: demoObjections.question, b: demoObjections.answer }).from(demoObjections).where(isNotNull(demoObjections.approvedAt)),
  ])
  return [
    ...open.map((r) => ({ kind: 'open_question' as const, text: `${r.a} ${r.b}` })),
    ...discovery.map((r) => ({ kind: 'discovery' as const, text: `${r.a} ${r.b}` })),
    ...values.map((r) => ({ kind: 'value' as const, text: r.a })),
    ...stories.map((r) => ({ kind: 'story' as const, text: `${r.a} ${r.b} ${r.c}` })),
    ...objections.map((r) => ({ kind: 'objection' as const, text: `${r.a} ${r.b}` })),
  ]
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Matching content per skill key, or null while Demos is off (its content is hidden then). */
export async function skillContentFor(skills: readonly { key: string; name: string }[]): Promise<Record<string, SkillContentCounts> | null> {
  if (!(await isDemosEnabled())) return null
  if (skills.length === 0) return {}
  // A deleted criterion is keyed by its name and has no "look for" text left to match.
  const ids = skills.map((s) => s.key).filter((k) => UUID.test(k))
  const [items, criteria] = await Promise.all([
    approvedSkillContent(),
    ids.length === 0 ? [] : db.select({ id: aiAssessmentCriteria.id, lookFor: aiAssessmentCriteria.lookFor }).from(aiAssessmentCriteria)
      .where(inArray(aiAssessmentCriteria.id, ids)),
  ])
  const lookFor = new Map(criteria.map((c) => [c.id, c.lookFor]))
  return Object.fromEntries(skills.map((s) => [s.key, matchSkillContent({ name: s.name, lookFor: lookFor.get(s.key) ?? '' }, items)]))
}
