import { describe, expect, it } from 'vitest'
import { PLAYBOOK_GROUPS, PLAYBOOK_SECTION_ICONS, PLAYBOOK_SECTION_STEP, visiblePlaybookGroups } from './playbookSections.js'
import { emptyContentCounts, SETUP_STEP_TIER, setupSteps, type PlaybookSetupStatus } from '../../shared/playbookSetup.js'

const status: PlaybookSetupStatus = {
  demosEnabled: true, demoTypeCount: 1, products: [], shared: emptyContentCounts(), totals: emptyContentCounts(),
  personas: 11, docSources: 0, prepSteps: 3, reviewChoices: { assessment: 4, sentiment: 4, nextStep: 6, followUp: 4 },
}

describe('PLAYBOOK_GROUPS', () => {
  it('opens with the Setup Guide, then Products', () => {
    expect(PLAYBOOK_GROUPS.map((g) => g.key).slice(0, 2)).toEqual(['start_here', 'products'])
  })

  it('lists every section exactly once', () => {
    const listed = PLAYBOOK_GROUPS.flatMap((g) => g.items)
    expect(new Set(listed).size).toBe(listed.length)
    expect([...listed].sort()).toEqual(Object.keys(PLAYBOOK_SECTION_ICONS).sort())
  })

  it('keeps only Products with Demos off', () => {
    expect(visiblePlaybookGroups(false).flatMap((g) => g.items)).toEqual(['products'])
  })
})

describe('PLAYBOOK_SECTION_STEP', () => {
  it('names the Setup Guide step that opens each page', () => {
    const steps = setupSteps(status, null)
    for (const [section, key] of Object.entries(PLAYBOOK_SECTION_STEP)) {
      const step = steps.find((s) => s.key === key)
      expect(step, section).toBeDefined()
      expect(step!.target, section).toEqual({ kind: 'playbooks', section })
    }
  })

  it('covers every page but the guide', () => {
    expect(Object.keys(PLAYBOOK_SECTION_STEP).sort()).toEqual(Object.keys(PLAYBOOK_SECTION_ICONS).filter((k) => k !== 'setup_guide').sort())
  })

  it('gives every step the tier setupSteps uses', () => {
    for (const s of setupSteps(status, null)) expect(s.tier, s.key).toBe(SETUP_STEP_TIER[s.key])
  })
})
