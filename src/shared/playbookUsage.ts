// Playbook Usage dashboard (v1.599.0): how Playbooks content behaved in the
// demos the team ran. Content level only: it holds no person and no demo.
// A run points at steps by id (src/shared/demoRun.ts) and the plan is never
// stored, so a step counts for a run only when the run touched it: shown
// (time spent on it, not skipped) or skipped.

/** A step whose average time is at least this many times its planned time runs long. */
export const PLAYBOOK_LONG_RATIO = 1.5
/** A step needs this many showings before it can be called long. */
export const PLAYBOOK_LONG_MIN_RUNS = 2

export interface PlaybookRunInput {
  /** Use cases the demo's script picks (empty when none was picked). */
  scriptUseCaseIds: string[]
  /** True when the demo was presented and its run ended. */
  ran: boolean
  stepSeconds: Record<string, number>
  skippedStepIds: string[]
  /** Competitor names the presenter marked as raised, each once. */
  competitors: string[]
}

export interface PlaybookStepFact {
  id: string
  title: string
  useCaseId: string | null
  plannedMinutes: number
}

export interface PlaybookUseCaseFact {
  id: string
  title: string
  /** Null for a use case for All products. */
  productName: string | null
}

export interface PlaybookUseCaseRow {
  id: string
  title: string
  productName: string | null
  /** Demos whose script picks it. */
  scripted: number
  /** Runs that showed at least one of its steps. */
  run: number
  stepsShown: number
  stepsSkipped: number
  /** Seconds planned and spent over the steps shown. */
  plannedSeconds: number
  actualSeconds: number
}

export interface PlaybookStepRow {
  id: string
  title: string
  useCaseTitle: string | null
  shown: number
  skipped: number
  plannedMinutes: number
  /** Average seconds over the runs that showed it; null when none did. */
  avgSeconds: number | null
  long: boolean
}

export interface PlaybookUsage {
  totals: {
    demosRun: number
    demosScripted: number
    stepsShown: number
    stepsSkipped: number
    stepsLong: number
    /** Use cases listed that no demo scripted and no run showed. */
    useCasesUnused: number
    competitorDemos: number
  }
  useCases: PlaybookUseCaseRow[]
  steps: PlaybookStepRow[]
  competitors: { name: string; demos: number }[]
}

/** Skipped steps as a whole percent of the steps a run touched; null with none. */
export function skipRate(c: { stepsShown: number; stepsSkipped: number }): number | null {
  const all = c.stepsShown + c.stepsSkipped
  return all === 0 ? null : Math.round((c.stepsSkipped / all) * 100)
}

/** Average minutes (one decimal) a run of the use case went over (+) or under (-) plan; null when it never ran. */
export function minutesVsPlan(u: Pick<PlaybookUseCaseRow, 'run' | 'plannedSeconds' | 'actualSeconds'>): number | null {
  return u.run === 0 ? null : Math.round((u.actualSeconds - u.plannedSeconds) / u.run / 6) / 10
}

export function summarizePlaybookUsage(
  runs: readonly PlaybookRunInput[],
  steps: readonly PlaybookStepFact[],
  useCases: readonly PlaybookUseCaseFact[],
): PlaybookUsage {
  const stepById = new Map(steps.map((s) => [s.id, s]))
  const ucRows = new Map<string, PlaybookUseCaseRow>(useCases.map((u) => [u.id, {
    id: u.id, title: u.title, productName: u.productName, scripted: 0, run: 0, stepsShown: 0, stepsSkipped: 0, plannedSeconds: 0, actualSeconds: 0,
  }]))
  const stepAgg = new Map<string, { shown: number; skipped: number; seconds: number }>()
  const aggOf = (id: string) => {
    let a = stepAgg.get(id)
    if (!a) { a = { shown: 0, skipped: 0, seconds: 0 }; stepAgg.set(id, a) }
    return a
  }
  const competitors = new Map<string, { name: string; demos: number }>()
  const totals = { demosRun: 0, demosScripted: 0, stepsShown: 0, stepsSkipped: 0, stepsLong: 0, useCasesUnused: 0, competitorDemos: 0 }

  for (const r of runs) {
    const scripted = [...new Set(r.scriptUseCaseIds)].filter((id) => ucRows.has(id))
    if (scripted.length > 0) totals.demosScripted += 1
    for (const id of scripted) ucRows.get(id)!.scripted += 1
    if (!r.ran) continue
    totals.demosRun += 1
    const skipped = new Set(r.skippedStepIds)
    const ranUseCases = new Set<string>()
    for (const id of skipped) {
      const step = stepById.get(id)
      if (!step) continue
      aggOf(id).skipped += 1
      totals.stepsSkipped += 1
      const uc = step.useCaseId ? ucRows.get(step.useCaseId) : undefined
      if (uc) uc.stepsSkipped += 1
    }
    for (const [id, raw] of Object.entries(r.stepSeconds)) {
      const step = stepById.get(id)
      const seconds = Number(raw)
      if (!step || skipped.has(id) || !Number.isFinite(seconds) || seconds <= 0) continue
      const a = aggOf(id)
      a.shown += 1
      a.seconds += seconds
      totals.stepsShown += 1
      const uc = step.useCaseId ? ucRows.get(step.useCaseId) : undefined
      if (uc) {
        uc.stepsShown += 1
        uc.plannedSeconds += step.plannedMinutes * 60
        uc.actualSeconds += seconds
        ranUseCases.add(uc.id)
      }
    }
    for (const id of ranUseCases) ucRows.get(id)!.run += 1
    const names = new Map<string, string>()
    for (const n of r.competitors) {
      const name = n.trim()
      if (name !== '' && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
    }
    if (names.size > 0) totals.competitorDemos += 1
    for (const [key, name] of names) {
      const c = competitors.get(key)
      if (c) c.demos += 1
      else competitors.set(key, { name, demos: 1 })
    }
  }

  const stepRows: PlaybookStepRow[] = []
  for (const [id, a] of stepAgg) {
    const step = stepById.get(id)!
    const avgSeconds = a.shown === 0 ? null : Math.round(a.seconds / a.shown)
    const long = avgSeconds !== null && a.shown >= PLAYBOOK_LONG_MIN_RUNS && step.plannedMinutes > 0
      && avgSeconds >= step.plannedMinutes * 60 * PLAYBOOK_LONG_RATIO
    if (long) totals.stepsLong += 1
    stepRows.push({
      id, title: step.title, useCaseTitle: step.useCaseId ? ucRows.get(step.useCaseId)?.title ?? null : null,
      shown: a.shown, skipped: a.skipped, plannedMinutes: step.plannedMinutes, avgSeconds, long,
    })
  }
  const useCaseRows = [...ucRows.values()]
  totals.useCasesUnused = useCaseRows.filter((u) => u.scripted === 0 && u.run === 0).length
  return {
    totals,
    useCases: useCaseRows,
    steps: stepRows,
    competitors: [...competitors.values()].sort((a, b) => b.demos - a.demos || a.name.localeCompare(b.name)),
  }
}
