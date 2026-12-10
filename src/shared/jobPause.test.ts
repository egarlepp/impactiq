import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PAUSE_EXEMPT_JOBS } from './jobPause.js'

// Admin → Scheduling's pause card lists each exempt job with a description
// from admin.scheduling.pause.exempt.<jobKey>; a job added to the list without
// one shows the raw key (v1.587.0 fixed demo_run_auto_end).
const LOCALES = ['en', 'de', 'es', 'fr', 'it', 'ja', 'pt'] as const
type Locale = { admin: { scheduling: { pause: { exempt: Record<string, string> } } } }
const exempt = (l: string) => (JSON.parse(readFileSync(
  fileURLToPath(new URL(`../client/i18n/locales/${l}/translation.json`, import.meta.url)), 'utf8',
)) as Locale).admin.scheduling.pause.exempt

describe('PAUSE_EXEMPT_JOBS', () => {
  it.each(LOCALES)('every exempt job has a description in %s', (l) => {
    const texts = exempt(l)
    for (const job of PAUSE_EXEMPT_JOBS) expect(texts[job], `${l}: ${job}`).toBeTruthy()
  })
})
