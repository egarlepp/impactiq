import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BASE_PREP_STEPS, checksForProducts, prepStepText } from './demoPrepSteps.js'

// Migration 0255 carries the base steps as literal SQL and their text lives in the locale files;
// this keeps the list, the migration and every locale in step.
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('Before You Share base steps', () => {
  it('match the rows migration 0255 adds, in order', () => {
    const rows = [...read('../../drizzle/migrations/0255_demo_prep_steps.sql').matchAll(/^ {2}\('(\w+)', (\d+)\)/gm)]
    expect(rows.map((m) => [m[1], Number(m[2])])).toEqual(BASE_PREP_STEPS.map((key, n) => [key, n]))
  })

  it('have text in every locale', () => {
    for (const l of ['en', 'de', 'fr', 'es', 'ja', 'pt', 'it']) {
      const { demos } = JSON.parse(read(`../client/i18n/locales/${l}/translation.json`)) as { demos: { prep_step: Record<string, string> } }
      expect(Object.keys(demos.prep_step).sort(), l).toEqual([...BASE_PREP_STEPS].sort())
    }
  })
})

describe('prepStepText', () => {
  it('prefers a stored label, else the base step locale string', () => {
    const t = (k: string) => `T:${k}`
    expect(prepStepText({ key: 'windows', label: null }, t)).toBe('T:demos.prep_step.windows')
    expect(prepStepText({ key: 'windows', label: 'Close Slack' }, t)).toBe('Close Slack')
  })
})

describe('checksForProducts', () => {
  const step = (id: string, productIds: string[] | 'all') => ({ id, key: null, label: id, allProducts: productIds === 'all', productIds: productIds === 'all' ? [] : productIds })
  const vault = { id: 'v', name: 'Vault' }
  const gate = { id: 'g', name: 'Gate' }

  it('keeps list order and names the demo products a step is for', () => {
    const checks = checksForProducts([step('one', 'all'), step('two', ['g', 'x']), step('three', ['x']), step('four', ['v', 'g'])], [vault, gate])
    expect(checks.map((c) => [c.id, c.products])).toEqual([['one', []], ['two', ['Gate']], ['four', ['Vault', 'Gate']]])
  })

  it('never widens a step whose products were deleted to every demo', () => {
    expect(checksForProducts([step('orphan', [])], [vault])).toEqual([])
  })
})
