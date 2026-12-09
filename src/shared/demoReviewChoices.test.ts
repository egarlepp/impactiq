import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BASE_REVIEW_CHOICES, REVIEW_CHOICE_KINDS, categoryFits, reviewChoiceText, wordCount } from './demoReviewChoices.js'

// Migration 0232 carries the base items as literal SQL and their text lives in the locale files;
// this keeps the list, the migration and every locale in step.
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const migration = read('../../drizzle/migrations/0232_demo_review_choices.sql')
const LOCALES = ['en', 'de', 'fr', 'es', 'ja', 'pt', 'it']
const locale = (l: string) => JSON.parse(read(`../client/i18n/locales/${l}/translation.json`)) as { demos: { review_choice: Record<string, string>; review_category: Record<string, string> } }

describe('After The Demo base items', () => {
  it('match the rows migration 0232 adds, in order', () => {
    for (const [n, c] of BASE_REVIEW_CHOICES.entries()) {
      const color = c.iconColor ? `'${c.iconColor}'` : 'NULL'
      const category = c.category ? `'${c.category}'` : 'NULL'
      expect(migration).toContain(`('${c.kind}', '${c.key}', '${c.icon}', ${color}, ${category}, ${n})`)
    }
    expect(migration.match(/^ {2}\('\w+', '\w+'/gm)).toHaveLength(BASE_REVIEW_CHOICES.length)
  })

  it('have text and categories in every locale', () => {
    for (const l of LOCALES) {
      const d = locale(l).demos
      for (const c of BASE_REVIEW_CHOICES) {
        expect(d.review_choice[c.key], `${l} ${c.key}`).toBeTruthy()
        if (c.category) expect(d.review_category[c.category], `${l} ${c.category}`).toBeTruthy()
      }
    }
  })

  it('are unique per list, give every list something, and fit their categories', () => {
    expect(new Set(BASE_REVIEW_CHOICES.map((c) => `${c.kind}:${c.key}`)).size).toBe(BASE_REVIEW_CHOICES.length)
    for (const k of REVIEW_CHOICE_KINDS) expect(BASE_REVIEW_CHOICES.some((c) => c.kind === k)).toBe(true)
    for (const c of BASE_REVIEW_CHOICES) expect(categoryFits(c.kind, c.category)).toBe(true)
  })

  it('suggests names of 1 to 3 words in English', () => {
    const en = locale('en').demos.review_choice
    for (const c of BASE_REVIEW_CHOICES) {
      if (c.kind === 'follow_up') continue
      expect(wordCount(en[c.key]!.replace('{{evalTerm}}', 'POx').replace(/\s*\(.*\)/, '')), c.key).toBeLessThanOrEqual(3)
    }
  })
})

describe('categoryFits', () => {
  it('needs a category of its own list on Assessment and Sentiment, and none elsewhere', () => {
    expect(categoryFits('assessment', 'gap')).toBe(true)
    expect(categoryFits('assessment', 'positive')).toBe(false)
    expect(categoryFits('sentiment', null)).toBe(false)
    expect(categoryFits('next_step', null)).toBe(true)
    expect(categoryFits('follow_up', 'fit')).toBe(false)
  })
})

describe('reviewChoiceText', () => {
  it('prefers a stored label, else the base item locale string', () => {
    const t = (k: string) => `T:${k}`
    expect(reviewChoiceText({ key: 'stalled', label: null }, t)).toBe('T:demos.review_choice.stalled')
    expect(reviewChoiceText({ key: 'stalled', label: 'On hold' }, t)).toBe('On hold')
    expect(reviewChoiceText({ key: null, label: 'Mine' }, t)).toBe('Mine')
  })
})
