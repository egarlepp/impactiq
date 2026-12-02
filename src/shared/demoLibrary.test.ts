import { describe, it, expect } from 'vitest'
import { filterLibraryProduct, groupLibraryProducts, libraryItemCount, libraryMinutes, libraryWords, type DemoLibraryProduct } from './demoLibrary.js'
import type { DemoStep } from './demoSteps.js'

const step = (id: string, title: string, extra: Partial<DemoStep> = {}): DemoStep => ({
  id, productId: 'p1', position: 0, title, durationMinutes: 5, optional: false, role: 'core',
  talkTrack: [], doSteps: [], keyPoints: [], why: '', checkIn: '', icon: null, iconColor: null, updatedAt: '2026-01-01T00:00:00.000Z', ...extra,
})

const product = (extra: Partial<DemoLibraryProduct> = {}): DemoLibraryProduct => ({
  id: 'p1', name: 'Acme Vault', icon: null, iconColor: null, tagline: 'Backups you can trust', family: 'Data', moduleLabel: 'Restore',
  closingQuestion: 'Does this cover your restore needs?',
  steps: [
    step('s1', 'Welcome', { talkTrack: ['Thank them for the time'] }),
    step('s2', 'Run a restore', { durationMinutes: 10, doSteps: [{ action: 'Open the catalog', nav: 'Settings → Snapshots', tip: '' }], keyPoints: ['Restores in minutes'] }),
  ],
  discovery: [{ id: 'd1', productId: 'p1', position: 0, question: 'How do you back up today?', hint: '', options: [{ label: 'Tape', impactType: 'warn', impactText: 'Lead with speed' }], updatedAt: '' }],
  objections: [{ id: 'o1', productId: 'p1', position: 0, question: 'Is it expensive?', answer: 'Priced per site.', updatedAt: '' }],
  competitors: [{ id: 'c1', productId: 'p1', position: 0, competitor: 'Globex', points: [{ headline: 'No agents', detail: 'Nothing to install' }], updatedAt: '' }],
  rescue: [{ id: 'r1', question: 'Does it work offline?', answer: 'It syncs later.', keywords: ['air gap'] }],
  docs: false,
  ...extra,
})

describe('the Demo Library search', () => {
  it('splits a search into lower-case words', () => {
    expect(libraryWords('  Restore   SPEED ')).toEqual(['restore', 'speed'])
    expect(libraryWords('   ')).toEqual([])
  })

  it('changes nothing for an empty search', () => {
    const p = product()
    expect(filterLibraryProduct(p, '  ')).toBe(p)
  })

  it('keeps only the content that holds every word, wherever in the item it is', () => {
    const cut = filterLibraryProduct(product(), 'snapshots minutes')
    expect(cut.steps.map((s) => s.id)).toEqual(['s2'])
    expect([cut.discovery, cut.objections, cut.competitors, cut.rescue].every((l) => l.length === 0)).toBe(true)
    expect(cut.closingQuestion).toBe('')
    expect(libraryItemCount(cut)).toBe(1)
    // Words in two different items do not add up to a match.
    expect(libraryItemCount(filterLibraryProduct(product(), 'welcome globex'))).toBe(0)
  })

  it('searches discovery options, competitor points, Rescue Me keywords and the closing question', () => {
    expect(filterLibraryProduct(product(), 'tape').discovery).toHaveLength(1)
    expect(filterLibraryProduct(product(), 'install').competitors).toHaveLength(1)
    expect(filterLibraryProduct(product(), 'AIR GAP').rescue).toHaveLength(1)
    expect(filterLibraryProduct(product(), 'restore needs').closingQuestion).not.toBe('')
  })

  it('keeps the whole product when the search matches the product itself', () => {
    const p = product()
    expect(filterLibraryProduct(p, 'acme')).toBe(p)
    expect(filterLibraryProduct(p, 'data restore')).toBe(p)
  })
})

describe('the Demo Library list', () => {
  it('counts content and adds up step minutes', () => {
    expect(libraryItemCount(product())).toBe(7)
    expect(libraryItemCount(product({ closingQuestion: '  ' }))).toBe(6)
    expect(libraryMinutes(product())).toBe(15)
  })

  it('groups products under their type, with untyped products last', () => {
    const groups = groupLibraryProducts([
      product({ id: 'a', name: 'Zeta', family: null }),
      product({ id: 'b', name: 'Beta', family: 'Security' }),
      product({ id: 'c', name: 'Alpha', family: 'Security' }),
      product({ id: 'd', name: 'Gamma', family: 'Data' }),
    ])
    expect(groups.map((g) => [g.family, g.products.map((p) => p.name)])).toEqual([
      ['Data', ['Gamma']], ['Security', ['Alpha', 'Beta']], [null, ['Zeta']],
    ])
  })
})
