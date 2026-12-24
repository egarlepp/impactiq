import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CARD_BAR_LOOK, CARD_BAR_LOOKS, cardBarClass, type CardBarLook } from './card-bar.js'

const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8')
const looks = Object.keys(CARD_BAR_LOOKS) as CardBarLook[]

describe('card title bar looks', () => {
  it('uses a look that exists', () => {
    expect(looks).toContain(CARD_BAR_LOOK)
  })

  it.each(looks.filter((l) => l !== 'plain'))('%s has its rule in index.css, mixed from the theme color', (look) => {
    const rules = css.split('}').filter((r) => r.includes(`.card-bar-${look}`))
    expect(rules.length).toBeGreaterThan(0)
    expect(rules.join('')).toContain('var(--color-primary-light')
  })

  it.each(looks)('%s turns on dark mode colors only for a dark bar', (look) => {
    expect(cardBarClass(look).split(' ').includes('dark')).toBe(CARD_BAR_LOOKS[look].dark)
  })
})
