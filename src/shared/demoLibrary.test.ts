import { describe, it, expect } from 'vitest'
import {
  filterLibraryProduct, filterLibraryTemplates, groupLibraryProducts, libraryItemCount, libraryMinutes, libraryTemplateContent, libraryWords,
  readLibraryCategoryPrefs, toggleLibraryCategoryShown, type DemoLibraryProduct, type DemoLibraryTemplate,
} from './demoLibrary.js'
import type { DemoStep } from './demoSteps.js'

const step = (id: string, title: string, extra: Partial<DemoStep> = {}): DemoStep => ({
  id, productId: 'p1', useCaseId: null, position: 0, title, durationMinutes: 5, optional: false, role: 'core',
  talkTrack: [], doSteps: [], keyPoints: [], why: '', checkIn: '', icon: null, iconColor: null, updatedAt: '2026-01-01T00:00:00.000Z', ...extra,
})

const product = (extra: Partial<DemoLibraryProduct> = {}): DemoLibraryProduct => ({
  id: 'p1', name: 'Acme Vault', icon: null, iconColor: null, tagline: 'Backups you can trust', family: 'Data', moduleLabel: 'Restore',
  closingQuestion: 'Does this cover your restore needs?',
  useCases: [],
  steps: [
    step('s1', 'Welcome', { talkTrack: ['Thank them for the time'] }),
    step('s2', 'Run a restore', { durationMinutes: 10, doSteps: [{ action: 'Open the catalog', nav: 'Settings → Snapshots', tip: '' }], keyPoints: ['Restores in minutes'] }),
  ],
  discovery: [{ id: 'd1', productId: 'p1', position: 0, kind: 'choice', groupLabel: '', question: 'How do you back up today?', hint: '', options: [{ label: 'Tape', impactType: 'warn', impactText: 'Lead with speed' }], updatedAt: '' }],
  objections: [{ id: 'o1', productId: 'p1', position: 0, question: 'Is it expensive?', answer: 'Priced per site.', updatedAt: '' }],
  competitors: [{ id: 'c1', productId: 'p1', position: 0, competitor: 'Globex', points: [{ headline: 'No agents', detail: 'Nothing to install' }], updatedAt: '' }],
  rescue: [{ id: 'r1', question: 'Does it work offline?', answer: 'It syncs later.', keywords: ['air gap'] }],
  valueStatements: [], stories: [], openQuestions: [],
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

describe('the Demo Library template categories', () => {
  const template = (extra: Partial<DemoLibraryTemplate> = {}): DemoLibraryTemplate => ({
    id: 't1', scope: 'personal', name: 'First look', description: 'For an operations team', products: [{ id: 'p1', name: 'Acme Vault' }],
    roles: ['CIO'], notes: 'Bring the restore numbers', subtypeName: 'Overview', ...extra,
  })

  it('finds a template by its name, description, products, roles, Subtype and prep notes', () => {
    const list = [template(), template({ id: 't2', name: 'Deep dive', description: '', products: [], roles: [], notes: '', subtypeName: null })]
    expect(filterLibraryTemplates(list, '')).toHaveLength(2)
    for (const q of ['first', 'operations', 'vault', 'cio', 'overview', 'restore numbers']) expect(filterLibraryTemplates(list, q).map((t) => t.id)).toEqual(['t1'])
    expect(filterLibraryTemplates(list, 'first dive')).toEqual([])
  })

  it('reads stored category choices safely and never hides every category', () => {
    expect(readLibraryCategoryPrefs(null)).toEqual({ hidden: [], folded: [] })
    expect(readLibraryCategoryPrefs({ hidden: ['team', 'nope', 3], folded: 'x' })).toEqual({ hidden: ['team'], folded: [] })
    expect(readLibraryCategoryPrefs({ hidden: ['system', 'personal', 'team'], folded: ['team'] })).toEqual({ hidden: [], folded: ['team'] })
  })

  it('shows and hides a category, but refuses to hide the last one shown', () => {
    let prefs = toggleLibraryCategoryShown({ hidden: [], folded: [] }, 'team')
    prefs = toggleLibraryCategoryShown(prefs, 'system')
    expect(prefs.hidden).toEqual(['system', 'team'])
    expect(toggleLibraryCategoryShown(prefs, 'personal')).toBe(prefs)
    expect(toggleLibraryCategoryShown(prefs, 'team').hidden).toEqual(['system'])
  })

  it("lays a template's products one after the other, names the ones the team cannot demo, and lists a shared answer once", () => {
    const a = product()
    const b = product({ id: 'p2', name: 'Acme Relay', closingQuestion: ' ', steps: [step('s9', 'Route a message')] })
    const content = libraryTemplateContent({ products: [{ id: 'p2', name: 'Acme Relay' }, { id: 'gone', name: 'Acme Old' }, { id: 'p1', name: 'Acme Vault' }] }, [a, b])
    expect(content.products.map((p) => p.id)).toEqual(['p2', 'p1'])
    expect(content.missing).toEqual(['Acme Old'])
    expect(content.steps.map((s) => s.id)).toEqual(['s9', 's1', 's2'])
    expect(content.closingQuestions.map((q) => q.productId)).toEqual(['p1'])
    expect(content.rescue.map((r) => r.id)).toEqual(['r1'])
    expect(content.scripted).toBe(false)
  })

  it('lists a scripted template\'s steps as a demo planned from it would run them (v1.571.0)', () => {
    const p = product({ steps: [
      step('s1', 'Welcome', { role: 'opening', position: 0 }),
      step('s2', 'Run a restore', { useCaseId: 'u1', position: 1 }),
      step('s3', 'Schedule backups', { useCaseId: 'u2', position: 2 }),
      step('s4', 'Check the report', { useCaseId: 'u2', position: 3 }),
    ] })
    const template = { products: [{ id: 'p1', name: 'Acme Vault' }] }
    const content = libraryTemplateContent({ ...template, script: [{ useCaseId: 'u2', skipStepIds: ['s4'] }, { useCaseId: 'u1', skipStepIds: [] }] }, [p])
    expect(content.scripted).toBe(true)
    expect(content.steps.map((s) => s.id)).toEqual(['s1', 's3', 's2'])
    // A script naming nothing these products still have lists every step, as a template with no script does.
    const gone = libraryTemplateContent({ ...template, script: [{ useCaseId: 'gone', skipStepIds: [] }] }, [p])
    expect(gone.scripted).toBe(false)
    expect(gone.steps.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4'])
  })
})
