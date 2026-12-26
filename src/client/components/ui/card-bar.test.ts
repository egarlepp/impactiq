import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CARD_BAR_LOOK_KEYS, CARD_BAR_LOOKS, DEFAULT_CARD_BAR_LOOK, cardBarLookOf } from '../../../shared/cardBar.js'
import { cardBarClass } from './card-bar.js'

const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8')

describe('card title bar looks', () => {
  it('falls back to the default look for a theme that names none, or one that is gone', () => {
    expect(cardBarLookOf(undefined)).toBe(DEFAULT_CARD_BAR_LOOK)
    expect(cardBarLookOf('neon')).toBe(DEFAULT_CARD_BAR_LOOK)
    expect(cardBarLookOf('plain')).toBe('plain')
  })

  it.each(CARD_BAR_LOOK_KEYS.filter((l) => l !== 'plain'))('%s has its rule in index.css, mixed from the theme color', (look) => {
    const rules = css.split('}').filter((r) => r.includes(`.card-bar-${look}`))
    expect(rules.length).toBeGreaterThan(0)
    expect(rules.join('')).toContain('var(--color-primary-light')
  })

  it.each(CARD_BAR_LOOK_KEYS)('%s turns on dark mode colors only for a dark bar', (look) => {
    expect(cardBarClass(look).split(' ').includes('dark')).toBe(CARD_BAR_LOOKS[look].dark)
  })

  it.each(['en', 'de', 'fr', 'es', 'ja', 'pt', 'it'])('every look has a name and a description in %s', (lang) => {
    const file = readFileSync(new URL(`../../i18n/locales/${lang}/translation.json`, import.meta.url), 'utf8')
    const { admin: { themes } } = JSON.parse(file) as { admin: { themes: Record<string, string> } }
    for (const look of CARD_BAR_LOOK_KEYS) {
      expect(themes[`card_bar_${look}`]).toBeTruthy()
      expect(themes[`card_bar_${look}_about`]).toBeTruthy()
    }
  })
})

describe('card title bar height', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const bars = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx') && !f.endsWith('card-bar.tsx'))
    .flatMap((f) => [...readFileSync(join(root, f), 'utf8').matchAll(/<CardBar\s[\s\S]*?<\/CardBar>|<CardBar>[\s\S]*?<\/CardBar>/g)].map((m) => ({ file: f.replaceAll('\\', '/'), bar: m[0] })))
  // Today on Activities is the one taller bar; CollapsibleCard is taller only while folded.
  const TALLER = ['pages/WeeklyView.tsx', 'components/admin/CollapsibleCard.tsx']

  it('finds the bars', () => expect(bars.length).toBeGreaterThan(40))

  it('no bar sets its own height or holds a second line of text', () => {
    const wrong = bars.filter(({ file, bar }) => {
      const tag = bar.slice(0, bar.indexOf('>')).replace('p-0', '')
      return !TALLER.includes(file) && (/className=.*[\s"'](?:p|py|pt|pb|h|min-h)-\d/.test(tag) || /<p[\s>]/.test(bar))
    })
    expect(wrong.map((w) => w.file)).toEqual([])
  })
})

describe('Admin card descriptions', () => {
  const admin = fileURLToPath(new URL('../admin/', import.meta.url))

  it('run the full width of the card; only a centered empty-state hint is capped', () => {
    const capped = readdirSync(admin, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx'))
      .flatMap((f) => readFileSync(join(admin, f), 'utf8').split('\n').map((line, i) => ({ at: `${f}:${i + 1}`, line })))
      .filter(({ line }) => line.includes('max-w-prose') && !line.includes('mx-auto'))
    expect(capped.map((c) => c.at)).toEqual([])
  })
})
