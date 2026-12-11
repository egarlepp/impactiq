import { describe, it, expect } from 'vitest'
import { minutesVsPlan, skipRate, summarizePlaybookUsage, type PlaybookRunInput } from './playbookUsage.js'

const steps = [
  { id: 's1', title: 'Open', useCaseId: 'u1', plannedMinutes: 2 },
  { id: 's2', title: 'Policy', useCaseId: 'u1', plannedMinutes: 4 },
  { id: 's3', title: 'Report', useCaseId: 'u2', plannedMinutes: 5 },
]
const useCases = [
  { id: 'u1', title: 'Stop the spread', productName: 'Vault' },
  { id: 'u2', title: 'Audit', productName: null },
  { id: 'u3', title: 'Never used', productName: 'Vault' },
]
const run = (over: Partial<PlaybookRunInput>): PlaybookRunInput => ({ scriptUseCaseIds: [], ran: true, stepSeconds: {}, skippedStepIds: [], competitors: [], ...over })

describe('summarizePlaybookUsage', () => {
  it('counts shown, skipped and long steps, and rolls them up by use case', () => {
    const d = summarizePlaybookUsage([
      run({ scriptUseCaseIds: ['u1'], stepSeconds: { s1: 120, s2: 480, gone: 60 }, skippedStepIds: ['s3'], competitors: ['Rival', 'rival ', 'Other'] }),
      run({ stepSeconds: { s1: 100, s2: 420, s3: 30 }, skippedStepIds: ['s3'], competitors: ['RIVAL'] }),
      // Planned and scripted, never presented: counts as scripted only.
      run({ ran: false, scriptUseCaseIds: ['u1', 'u2', 'deleted'], stepSeconds: { s1: 999 } }),
    ], steps, useCases)
    expect(d.totals).toEqual({ demosRun: 2, demosScripted: 2, stepsShown: 4, stepsSkipped: 2, stepsLong: 1, useCasesUnused: 1, competitorDemos: 2 })
    const u1 = d.useCases.find((u) => u.id === 'u1')!
    expect(u1).toMatchObject({ scripted: 2, run: 2, stepsShown: 4, stepsSkipped: 0, plannedSeconds: 720, actualSeconds: 1120 })
    expect(minutesVsPlan(u1)).toBe(3.3)
    // A skipped step's time is never counted, even when the run stored some.
    expect(d.useCases.find((u) => u.id === 'u2')).toMatchObject({ scripted: 1, run: 0, stepsSkipped: 2 })
    expect(minutesVsPlan(d.useCases.find((u) => u.id === 'u3')!)).toBeNull()
    expect(d.steps.find((s) => s.id === 's2')).toMatchObject({ shown: 2, avgSeconds: 450, long: true, useCaseTitle: 'Stop the spread' })
    expect(d.steps.find((s) => s.id === 's1')!.long).toBe(false)
    expect(d.competitors).toEqual([{ name: 'Rival', demos: 2 }, { name: 'Other', demos: 1 }])
  })

  it('needs more than one showing to call a step long', () => {
    const d = summarizePlaybookUsage([run({ stepSeconds: { s1: 900 } })], steps, useCases)
    expect(d.steps[0]).toMatchObject({ long: false, avgSeconds: 900 })
    expect(d.totals.stepsLong).toBe(0)
  })

  it('works out the skip rate', () => {
    expect(skipRate({ stepsShown: 3, stepsSkipped: 1 })).toBe(25)
    expect(skipRate({ stepsShown: 0, stepsSkipped: 0 })).toBeNull()
  })
})
