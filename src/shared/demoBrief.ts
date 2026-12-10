// The prep brief of a planned demo (v1.513.0, docs/demos.md, phase 5). One
// click by the demo's owner asks the AI Assistant for a short brief written
// from what ImpactIQ already holds for the demo: the plan, who is on the call,
// the Opportunity and Account on the linked activity, earlier activities and
// demos there, and the owner's attached notes. One AI call per click. The
// brief is kept on the demo (demos.prep_brief) so opening the demo again never
// spends another call, and it is sent only to the demo's owner.
import type { DemoAssessmentBlockedReason } from './demoAssessment.js'

export const DEMO_BRIEF_SUMMARY_MAX = 700
export const DEMO_BRIEF_LINE_MAX = 240
export const DEMO_BRIEF_LINES_MAX = 5

/** Languages the brief can be written in: the app's own (src/client/i18n). */
export const DEMO_BRIEF_LANGUAGES = { en: 'English', de: 'German', fr: 'French', es: 'Spanish', ja: 'Japanese', pt: 'Portuguese', it: 'Italian' } as const
export type DemoBriefLanguage = keyof typeof DEMO_BRIEF_LANGUAGES

export function isDemoBriefLanguage(v: unknown): v is DemoBriefLanguage {
  return typeof v === 'string' && Object.hasOwn(DEMO_BRIEF_LANGUAGES, v)
}

/** The app language a browser locale such as "pt-BR" maps to; English when it is none of them. */
export function demoBriefLanguage(locale: string | null | undefined): DemoBriefLanguage {
  const base = (locale ?? '').toLowerCase().split('-')[0]
  return isDemoBriefLanguage(base) ? base : 'en'
}

export interface DemoBriefContent {
  /** Where things stand with this customer and what this demo is for, in a few sentences. */
  summary: string
  /** What to lead with or spend the time on. */
  focus: string[]
  /** What could go wrong or is still open. */
  watch: string[]
  /** Questions worth asking on the call. */
  questions: string[]
}

export interface DemoBrief extends DemoBriefContent {
  writtenAt: string
  /** The demo's planned steps are no longer the ones this brief was written from (v1.585.0): it says so and offers a rewrite. */
  planChanged: boolean
}

/** The ids of the planned steps a stored brief was written from, in order; null for a brief that kept none. */
export function briefPlanStepIds(raw: unknown): string[] | null {
  const ids = raw && typeof raw === 'object' ? (raw as Record<string, unknown>)['planStepIds'] : null
  return Array.isArray(ids) && ids.every((id): id is string => typeof id === 'string') ? ids : null
}

/** Whether two plans show the same steps in the same order. */
export function samePlanSteps(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

/** A demo that has ended or was closed is past preparing. */
export type DemoBriefBlockedReason = DemoAssessmentBlockedReason | 'closed' | 'no_products'

export interface DemoBriefView {
  /** False for anyone but the demo's owner: they get no brief and no button. */
  visible: boolean
  canWrite: boolean
  blockedReason: DemoBriefBlockedReason | null
  brief: DemoBrief | null
}

export const HIDDEN_DEMO_BRIEF: DemoBriefView = { visible: false, canWrite: false, blockedReason: 'not_owner', brief: null }

const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

function lines(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.map((item) => line(item, DEMO_BRIEF_LINE_MAX)).filter((s) => s !== '').slice(0, DEMO_BRIEF_LINES_MAX)
}

/** Trims and bounds a brief, whether it came from the AI or from the database. Null when there is no summary. */
export function cleanDemoBrief(raw: unknown): DemoBriefContent | null {
  if (!raw || typeof raw !== 'object') return null
  const v = raw as Record<string, unknown>
  const summary = typeof v['summary'] === 'string' ? v['summary'].trim().slice(0, DEMO_BRIEF_SUMMARY_MAX) : ''
  if (!summary) return null
  return { summary, focus: lines(v['focus']), watch: lines(v['watch']), questions: lines(v['questions']) }
}

/** Reads the AI's JSON answer. Null when it is not a brief. */
export function parseDemoBrief(text: string): DemoBriefContent | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return cleanDemoBrief(JSON.parse(text.slice(start, end + 1)))
  } catch {
    return null
  }
}

/** A demo can be prepared until its run has ended or it was closed. */
export function demoBriefOpen(demo: { status: string; runEndedAt: string | Date | null }): boolean {
  return demo.runEndedAt === null && demo.status !== 'completed' && demo.status !== 'abandoned'
}
