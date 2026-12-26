import { describe, expect, it } from 'vitest'
import de from '../i18n/locales/de/translation.json'
import en from '../i18n/locales/en/translation.json'
import es from '../i18n/locales/es/translation.json'
import fr from '../i18n/locales/fr/translation.json'
import it_ from '../i18n/locales/it/translation.json'
import ja from '../i18n/locales/ja/translation.json'
import pt from '../i18n/locales/pt/translation.json'
import { DASHBOARD_CARD_HELP, DASHBOARD_HELP, helpPageLabelKey } from './dashboardHelp.js'
import { DASHBOARD_GROUPS } from './dashboardTabs.js'

const LOCALES: Record<string, unknown> = { en, de, fr, es, ja, pt, it: it_ }
const TABS = DASHBOARD_GROUPS.flatMap((g) => g.tabs.map((tab) => tab.key))

function textAt(root: unknown, key: string): string | null {
  let node = root
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return null
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' && node.trim() !== '' ? node : null
}

const KEYS = [
  ...TABS.flatMap((tab) => ['question', 'source', 'setup'].map((part) => `dashboard_help.tabs.${tab}.${part}`)),
  ...Object.keys(DASHBOARD_CARD_HELP).flatMap((card) => ['source', 'setup'].map((part) => `dashboard_help.cards.${card}.${part}`)),
]

describe('dashboard help', () => {
  it('covers every dashboard in the menu and no other', () => {
    expect(Object.keys(DASHBOARD_HELP).sort()).toEqual([...TABS].sort())
  })

  it.each(Object.keys(LOCALES))('has a question, source and setup text for each in %s', (locale) => {
    expect(KEYS.filter((key) => textAt(LOCALES[locale], key) === null)).toEqual([])
  })

  it('has no English text left in another language', () => {
    for (const locale of Object.keys(LOCALES).filter((l) => l !== 'en')) {
      expect(KEYS.filter((key) => textAt(LOCALES[locale], key) === textAt(en, key)), locale).toEqual([])
    }
  })

  it.each(Object.keys(LOCALES))('names only settings pages and buttons that exist in %s', (locale) => {
    const missing = KEYS.flatMap((key) => [...(textAt(LOCALES[locale], key) ?? '').matchAll(/\$t\(([^)]+)\)/g)].map((m) => m[1]!))
      .filter((ref) => textAt(LOCALES[locale], ref) === null)
    expect(missing).toEqual([])
  })

  it('names every page it links to in the setup text', () => {
    const unnamed = [
      ...TABS.map((tab) => ({ key: `dashboard_help.tabs.${tab}.setup`, pages: DASHBOARD_HELP[tab] })),
      ...Object.entries(DASHBOARD_CARD_HELP).map(([card, pages]) => ({ key: `dashboard_help.cards.${card}.setup`, pages })),
    ].flatMap(({ key, pages }) => pages
      .filter((page) => !Object.values(LOCALES).every((l) => textAt(l, key)?.includes(`$t(${helpPageLabelKey(page)})`)))
      .map((page) => `${key}: ${page}`))
    expect(unnamed).toEqual([])
  })
})
