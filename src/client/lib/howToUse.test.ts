import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CurrentUser } from '../hooks/useCurrentUser.js'
import { guideTypeHref } from './activityTypeGuide.js'
import { DEMO_SECTIONS, HOW_TO_USE_GROUPS, howToUseHref, howToUseSectionForPath, howToUseSectionFromHash, howToUseText, visibleHowToUseGroups } from './howToUse.js'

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
    expect(howToUseSectionFromHash(new URL(guideTypeHref('t1'), 'https://x').hash)).toBe('activity_types')
    expect(howToUseSectionForPath('/demos/1/run')).toBe('demo_run')
  })

  it.each(LOCALES)('has a menu name, title, text and working links for every section (%s)', (lng) => {
    const text = manual(lng)
    const toc = text.toc as Record<string, string>
    const groups = text.groups as Record<string, string>
    const about = text.groups_about as Record<string, string>
    for (const g of HOW_TO_USE_GROUPS) {
      expect(groups[g.key]).toBeTruthy()
      expect(about[g.key]).toBeTruthy()
    }
    expect(Object.keys(toc).sort()).toEqual([...ids].sort())
    for (const id of ids) {
      expect(text[`${id}_title`]).toBeTruthy()
      const body = text[`${id}_body`] as string
      expect(body).toBeTruthy()
      for (const [, hash] of body.matchAll(/\]\((#[^)]*)\)/g)) expect(howToUseSectionFromHash(hash!), `${id}: ${hash}`).not.toBeNull()
    }
  })

  it('keeps the passage for the current Demos setting and no marker', () => {
    const body = 'A[[demos]], demo[[/demos]][[no-demos]] and b[[/no-demos]].\n\n[[demos]]Gone\n\n[[/demos]]End'
    expect(howToUseText(body, true)).toBe('A, demo.\n\nGone\n\nEnd')
    expect(howToUseText(body, false)).toBe('A and b.\n\nEnd')
  })

  // What may still say "demo" with Demos off: the page that turns it on, and the sample team.
  const STILL_NAMED = /Demo Feature|Demo Data|Demo-Funktion|Demo-Daten|Fonction Démos|Données de démo|Función de demos|Datos de demo\w*|Funzionalità demo|Dati demo|Recurso de demos|Dados de demo\w*|デモ機能|デモデータ/g

  it.each(LOCALES)('mentions no demo while Demos is off (%s)', (lng) => {
    const text = manual(lng)
    for (const id of seen(person([], true), false)) {
      const off = howToUseText(text[`${id}_body`] as string, false)
      expect(off).toBeTruthy()
      expect(off, id).not.toMatch(/\[\[|\]\]/)
      expect(off.replace(STILL_NAMED, ''), id).not.toMatch(/d[eé]mo(?!n)|デモ/i)
      for (const demo of DEMO_SECTIONS) expect(off).not.toContain(`#howto-${demo})`)
    }
  })

  it.each(LOCALES)('closes every Demos marker in every section (%s)', (lng) => {
    const text = manual(lng)
    for (const id of ids) expect(howToUseText(text[`${id}_body`] as string, true), id).not.toMatch(/\[\[|\]\]/)
    for (const id of ids) {
      const marks = [...(text[`${id}_body`] as string).matchAll(/\[\[(\/?)((?:no-)?demos)\]\]/g)]
      marks.forEach((m, i) => expect(i % 2 ? [m[1], m[2]] : m[1], id).toEqual(i % 2 ? ['/', marks[i - 1]![2]] : ''))
      expect(marks.length % 2, id).toBe(0)
    }
  })
})
