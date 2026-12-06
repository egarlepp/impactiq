import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DEMO_BASE_PERSONAS } from './basePersonas.js'
import { DEMO_PERSONA_TEXT_MAX } from '../../../shared/demoContent.js'

// Migration 0219 carries the base library as literal SQL; this keeps the two in step.
const migration = readFileSync(fileURLToPath(new URL('../../../../drizzle/migrations/0219_demo_personas.sql', import.meta.url)), 'utf8')
const sql = (s: string) => `'${s.replace(/'/g, "''")}'`

describe('the base library personas', () => {
  it('match the rows migration 0219 adds, field for field', () => {
    for (const p of DEMO_BASE_PERSONAS) {
      expect(migration).toContain(`(${sql(p.label)}, ${sql(p.groupLabel)}, ${sql(p.goals)}, ${sql(p.context)}, ${sql(p.frustrations)})`)
    }
    expect(migration.match(/^ {2}\('/gm)).toHaveLength(DEMO_BASE_PERSONAS.length)
  })

  it('each have a profile within the limit and a unique name', () => {
    for (const p of DEMO_BASE_PERSONAS) {
      for (const text of [p.goals, p.context, p.frustrations]) {
        expect(text.trim()).not.toBe('')
        expect(text.length).toBeLessThanOrEqual(DEMO_PERSONA_TEXT_MAX)
      }
    }
    expect(new Set(DEMO_BASE_PERSONAS.map((p) => p.label.toLowerCase())).size).toBe(DEMO_BASE_PERSONAS.length)
  })
})
