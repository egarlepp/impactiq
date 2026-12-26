import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CurrentUser } from '../hooks/useCurrentUser.js'
import { DEMO_SECTIONS, HOW_TO_USE_GROUPS, howToUseHref, howToUseSectionForPath, howToUseSectionFromHash, visibleHowToUseGroups } from './howToUse.js'

const LOCALES = ['en', 'de', 'fr', 'es', 'ja', 'pt', 'it']
const ids = HOW_TO_USE_GROUPS.flatMap((g) => g.sections.map((s) => s.id))
const manual = (lng: string): Record<string, unknown> =>
  (JSON.parse(readFileSync(new URL(`../i18n/locales/${lng}/translation.json`, import.meta.url), 'utf8')) as { how_to_use: Record<string, unknown> }).how_to_use
const person = (pages: string[], isAppAdmin = false) =>
  ({ isAppAdmin, permissions: Object.fromEntries(pages.map((p) => [p, true])) }) as unknown as CurrentUser
const seen = (user: CurrentUser, demos: boolean) => visibleHowToUseGroups(user, demos).flatMap((g) => g.sections.map((s) => s.id))

describe('How to Use sections', () => {
  it('lists every section once, starting with Get Started', () => {
    expect(new Set(ids).size).toBe(ids.length)
    expect(HOW_TO_USE_GROUPS[0]?.sections.map((s) => s.id)).toEqual(['overview', 'first_day', 'settings'])
  })

  it('leaves out what a contributor cannot open, and the groups left empty', () => {
    const contributor = person(['activities', 'demos', 'scheduling', 'notes', 'guide', 'settings'])
    expect(visibleHowToUseGroups(contributor, true).map((g) => g.key)).toEqual(['start', 'week', 'demo', 'help'])
    expect(seen(contributor, false).some((id) => DEMO_SECTIONS.includes(id))).toBe(false)
  })

  it('shows an App Admin everything while Demos is on', () => {
    expect(seen(person([], true), true)).toEqual(ids)
  })

  it('reads the section back from its link', () => {
    for (const id of ids) expect(howToUseSectionFromHash(new URL(howToUseHref(id), 'https://x').hash)).toBe(id)
    expect(howToUseSectionFromHash('#howto-nope')).toBeNull()
    expect(howToUseSectionFromHash('')).toBeNull()
    expect(howToUseSectionForPath('/demos/1/run')).toBe('demo_run')
  })

  it.each(LOCALES)('has a menu name, title, text and working links for every section (%s)', (lng) => {
    const text = manual(lng)
    const toc = text.toc as Record<string, string>
    const groups = text.groups as Record<string, string>
    for (const g of HOW_TO_USE_GROUPS) expect(groups[g.key]).toBeTruthy()
    expect(Object.keys(toc).sort()).toEqual([...ids].sort())
    for (const id of ids) {
      expect(text[`${id}_title`]).toBeTruthy()
      const body = text[`${id}_body`] as string
      expect(body).toBeTruthy()
      for (const [, hash] of body.matchAll(/\]\((#[^)]*)\)/g)) expect(howToUseSectionFromHash(hash!), `${id}: ${hash}`).not.toBeNull()
    }
  })
})
