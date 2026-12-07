import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DEMO_BASE_OPEN_QUESTIONS } from './baseOpenQuestions.js'
import { openQuestionStarterItems } from '../../../client/lib/openQuestionStarter.js'
import { OPEN_QUESTION_GROUP_MAX, OPEN_QUESTION_MAX, OPEN_QUESTION_STARTER_MAX } from '../../../shared/demoScriptLibrary.js'

// Migration 0225 carries the base library as literal SQL, and Add Starter Questions sends the
// same set from the locale files; this keeps the three in step.
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const migration = read('../../../../drizzle/migrations/0225_base_open_questions.sql')
const en = JSON.parse(read('../../../client/i18n/locales/en/translation.json')) as Record<string, unknown>
const sql = (s: string) => `'${s.replace(/'/g, "''")}'`

function lookup(key: string): string {
  let at: unknown = en
  for (const part of key.split('.')) at = (at as Record<string, unknown> | undefined)?.[part]
  return typeof at === 'string' ? at : key
}

describe('the base library open-ended questions', () => {
  it('match the rows migration 0225 adds, in order', () => {
    for (const [n, q] of DEMO_BASE_OPEN_QUESTIONS.entries()) {
      expect(migration).toContain(`(${n + 1}, ${sql(q.groupLabel)}, ${sql(q.question)})`)
    }
    expect(migration.match(/^ {2}\(\d+, '/gm)).toHaveLength(DEMO_BASE_OPEN_QUESTIONS.length)
  })

  it('are the English Add Starter Questions set', () => {
    expect(openQuestionStarterItems(lookup)).toEqual(DEMO_BASE_OPEN_QUESTIONS)
  })

  it('fit the limits and are unique', () => {
    expect(DEMO_BASE_OPEN_QUESTIONS.length).toBeLessThanOrEqual(OPEN_QUESTION_STARTER_MAX)
    for (const q of DEMO_BASE_OPEN_QUESTIONS) {
      expect(q.question.length).toBeLessThanOrEqual(OPEN_QUESTION_MAX)
      expect(q.groupLabel.length).toBeLessThanOrEqual(OPEN_QUESTION_GROUP_MAX)
    }
    expect(new Set(DEMO_BASE_OPEN_QUESTIONS.map((q) => q.question.toLowerCase())).size).toBe(DEMO_BASE_OPEN_QUESTIONS.length)
  })
})
