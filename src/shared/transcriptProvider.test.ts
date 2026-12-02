import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_TRANSCRIPT_PROVIDER, TRANSCRIPT_PROVIDER_IDS, isTranscriptProviderId, transcriptWordingVariables,
} from './transcriptProvider.js'

const LOCALES = ['en', 'de', 'fr', 'es', 'ja', 'pt', 'it'] as const

// Text about Gong's own setup keeps the literal name (see transcriptProvider.ts).
const LITERAL_NAME_ALLOWED = [
  'admin.integrations.gong.', 'errors.gong.', 'admin.scheduling.waiting_for.gong', 'admin.health.', 'admin.demo_data.gong_note',
]

function flatten(node: unknown, prefix: string, out: Map<string, string>): void {
  if (typeof node === 'string') { out.set(prefix, node); return }
  if (node === null || typeof node !== 'object') return
  for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
}

function loadLocale(locale: string): Map<string, string> {
  const path = fileURLToPath(new URL(`../client/i18n/locales/${locale}/translation.json`, import.meta.url))
  const out = new Map<string, string>()
  flatten(JSON.parse(readFileSync(path, 'utf8')) as unknown, '', out)
  return out
}

describe('transcript provider wording', () => {
  it('names every provider', () => {
    expect(transcriptWordingVariables('gong')).toEqual({ transcriptProvider: 'Gong' })
    for (const id of TRANSCRIPT_PROVIDER_IDS) expect(transcriptWordingVariables(id).transcriptProvider.length).toBeGreaterThan(0)
    expect(isTranscriptProviderId(DEFAULT_TRANSCRIPT_PROVIDER)).toBe(true)
    expect(isTranscriptProviderId('nope')).toBe(false)
    expect(isTranscriptProviderId(null)).toBe(false)
  })

  it.each(LOCALES)('%s names the provider only through {{transcriptProvider}} outside its own settings', (locale) => {
    const literal = [...loadLocale(locale)]
      .filter(([key, value]) => value.includes('Gong') && !LITERAL_NAME_ALLOWED.some((p) => key.startsWith(p)))
      .map(([key]) => key)
    expect(literal).toEqual([])
  })

  it.each(LOCALES)('%s uses the variable wherever English does', (locale) => {
    const en = loadLocale('en')
    const other = loadLocale(locale)
    const missing = [...en]
      .filter(([key, value]) => value.includes('{{transcriptProvider}}') && !(other.get(key) ?? '').includes('{{transcriptProvider}}'))
      .map(([key]) => key)
    expect(missing).toEqual([])
  })
})
