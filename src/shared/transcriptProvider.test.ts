import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_TRANSCRIPT_PROVIDER, TRANSCRIPT_PROVIDER_IDS, callSourceOf, granolaCallId, granolaNoteIdOf, isLinkableCallId,
  isTranscriptProviderId, transcriptWordingVariables,
} from './transcriptProvider.js'

const LOCALES = ['en', 'de', 'fr', 'es', 'ja', 'pt', 'it'] as const

// Text about Gong's own setup keeps the literal name (see transcriptProvider.ts).
const LITERAL_NAME_ALLOWED = [
  'admin.integrations.gong.', 'errors.gong.', 'admin.scheduling.waiting_for.gong', 'admin.health.', 'admin.demo_data.gong_note',
  'admin.integrations.granola.', 'errors.granola.', 'admin.scheduling.waiting_for.granola',
  'admin.integrations.kaia.', 'errors.kaia.', 'admin.scheduling.waiting_for.kaia',
]
const PROVIDER_NAMES = ['Gong', 'Granola', 'Kaia']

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

describe('whose call an id is', () => {
  it('reads the provider from the id', () => {
    expect(callSourceOf('7782342274025937895')).toBe('gong')
    expect(callSourceOf('demo-gong-12')).toBe('demo')
    expect(callSourceOf('granola-not_1d3tmYTlCICgjy')).toBe('granola')
    expect(callSourceOf('teams-0123456789abcdef0123456789abcdef')).toBe('teams')
    expect(isLinkableCallId('teams', 'teams-0123456789abcdef0123456789abcdef')).toBe(true)
    expect(isLinkableCallId('teams', 'teams-../x')).toBe(false)
    expect(isLinkableCallId('gong', 'teams-0123456789abcdef0123456789abcdef')).toBe(false)
    expect(callSourceOf('kaia-0123456789abcdef0123456789abcdef')).toBe('kaia')
    expect(isLinkableCallId('kaia', 'kaia-0123456789abcdef0123456789abcdef')).toBe(true)
    expect(isLinkableCallId('kaia', 'kaia-../x')).toBe(false)
    expect(isLinkableCallId('teams', 'kaia-0123456789abcdef0123456789abcdef')).toBe(false)
  })

  it('round-trips a Granola note id and refuses anything else', () => {
    const id = granolaCallId('not_1d3tmYTlCICgjy')
    expect(granolaNoteIdOf(id)).toBe('not_1d3tmYTlCICgjy')
    expect(granolaNoteIdOf('granola-not_short')).toBeNull()
    expect(granolaNoteIdOf('granola-not_1d3tmYTlCICgjy/../x')).toBeNull()
    expect(granolaNoteIdOf('12345')).toBeNull()
  })

  it('only lets a provider link its own calls', () => {
    expect(isLinkableCallId('gong', '12345')).toBe(true)
    expect(isLinkableCallId('gong', 'granola-not_1d3tmYTlCICgjy')).toBe(false)
    expect(isLinkableCallId('granola', 'granola-not_1d3tmYTlCICgjy')).toBe(true)
    expect(isLinkableCallId('granola', '12345')).toBe(false)
    expect(isLinkableCallId('granola', 'demo-gong-1')).toBe(false)
  })
})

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
      .filter(([key, value]) => PROVIDER_NAMES.some((n) => value.includes(n)) && !LITERAL_NAME_ALLOWED.some((p) => key.startsWith(p)))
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
