import { useCallback, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Check, CheckCircle2, ChevronRight, ChevronsDownUp, ChevronsUpDown, type LucideIcon } from 'lucide-react'
import { cn } from '../../../lib/utils.js'

// Plan a Demo (v1.531.0): the phases and step cards collapse and expand the
// same way as the edit forms' sections (components/admin/FormSection.tsx):
// a chevron that turns down when open, a one-line summary while closed, a
// status pill and a dashed line above the open body.

export const THEME_TEXT = 'text-[var(--color-primary-light,#2563eb)] dark:text-[var(--color-primary-dark,#3b82f6)]'
export const THEME_FILL = 'bg-[var(--color-primary-light,#2563eb)] text-[var(--color-primary-fg-light,#ffffff)] dark:bg-[var(--color-primary-dark,#3b82f6)] dark:text-[var(--color-primary-fg-dark,#ffffff)]'
export const THEME_BORDER = 'border-[var(--color-primary-light,#2563eb)] dark:border-[var(--color-primary-dark,#3b82f6)]'
export const THEME_SOFT = 'bg-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_10%,transparent)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_18%,transparent)]'
export const HINT = 'text-xs text-gray-500 dark:text-gray-400'
// v1.534.0: the deal bar and the run timeline in a darker tint of the theme
// color with a 3px theme edge (top on the deal bar, bottom on the timeline),
// so the two bars that frame the page follow whatever theme is active.
export const THEME_TINT = 'border bg-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_15%,white)] border-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_40%,white)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_22%,#1f2937)] dark:border-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_50%,#1f2937)]'
// The tint's border alone, for a white card that keeps the theme outline.
export const THEME_OUTLINE = 'border border-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_40%,white)] dark:border-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_50%,#1f2937)]'
export const THEME_EDGE_TOP = 'border-t-[3px] border-t-[var(--color-primary-light,#2563eb)] dark:border-t-[var(--color-primary-dark,#3b82f6)]'
export const THEME_EDGE_BOTTOM = 'border-b-[3px] border-b-[var(--color-primary-light,#2563eb)] dark:border-b-[var(--color-primary-dark,#3b82f6)]'

/** Where a step stands: every required field filled (done), some (partial), none yet (todo). */
export type PlanStepState = 'done' | 'partial' | 'todo'

/**
 * How strongly a phase shows its color (`phase-*` in index.css): the one being worked on, started, finished
 * (quieter), or not started (dashed outline).
 */
export type PhaseTone = 'current' | 'partial' | 'done' | 'todo'

export function phaseTone(steps: readonly PlanStepState[], current: boolean): PhaseTone {
  if (current) return 'current'
  if (steps.every((s) => s === 'done')) return 'done'
  return steps.some((s) => s !== 'todo') ? 'partial' : 'todo'
}

const PHASE_COLOR = ['demo-phase-1', 'demo-phase-2', 'demo-phase-3', 'demo-phase-4'] as const
const PHASE_TONE: Record<PhaseTone, string> = {
  current: 'phase-current', partial: 'phase-partial', done: 'phase-done', todo: 'phase-todo border-dashed',
}
export const PHASE_ICON_COLOR = 'text-[var(--phase-icon)]'

/** A phase card's outline and its color values, for the phase numbered `n` (from 1). */
export function phaseCardClass(n: number, tone: PhaseTone): string {
  return cn('border border-[var(--phase-line)]', PHASE_COLOR[n - 1], PHASE_TONE[tone])
}

export interface PlanOpenState {
  isOpen: (key: string) => boolean
  toggle: (key: string) => void
  /** Opens every key given, leaving the rest as they are. */
  open: (keys: readonly string[]) => void
  setAll: (keys: readonly string[], open: boolean) => void
  /** Opens exactly these keys and closes everything else. */
  only: (keys: readonly string[]) => void
}

/**
 * Which phases and cards are open. v1.576.0: nothing is remembered between
 * visits; the form opens step 1 on a new plan and the first unfinished step
 * on a saved demo (`only`), and the person opens the rest.
 */
export function usePlanOpen(initial: readonly string[] = []): PlanOpenState {
  const [state, setState] = useState<Record<string, boolean>>(() => Object.fromEntries(initial.map((k) => [k, true])))
  const update = useCallback((fn: (prev: Record<string, boolean>) => Record<string, boolean>) => setState(fn), [])
  return {
    isOpen: (key) => state[key] ?? false,
    toggle: (key) => update((prev) => ({ ...prev, [key]: !(prev[key] ?? false) })),
    open: (keys) => update((prev) => ({ ...prev, ...Object.fromEntries(keys.map((k) => [k, true])) })),
    setAll: (keys, open) => update((prev) => ({ ...prev, ...Object.fromEntries(keys.map((k) => [k, open])) })),
    only: (keys) => update(() => Object.fromEntries(keys.map((k) => [k, true]))),
  }
}

/** The number in a step's circle, in its phase's color: a tick once it is done. */
export function StepDot({ n, state, size = 'md' }: { n: number; state: PlanStepState; size?: 'sm' | 'md' }) {
  const { t } = useTranslation()
  const box = size === 'sm' ? 'h-6 w-6 text-[11px]' : 'h-7 w-7 text-xs'
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-bold',
        box,
        state === 'done' && 'bg-[var(--phase-chip)] text-[var(--phase-chip-text)]',
        state === 'partial' && 'border-2 border-[var(--phase)] bg-white text-[var(--phase)] dark:bg-gray-900',
        state === 'todo' && 'border-2 border-gray-300 bg-white text-gray-500 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-400',
      )}
    >
      {state === 'done' ? <Check className="h-3.5 w-3.5" aria-label={t('demos.plan_page.step_done')} /> : n}
    </span>
  )
}

export function StatusPill({ kind, label }: { kind: 'done' | 'missing' | 'muted'; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium',
        kind === 'done' && 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
        kind === 'missing' && 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300',
        kind === 'muted' && 'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300',
      )}
    >
      {kind === 'missing' ? <AlertCircle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
      {label}
    </span>
  )
}

/** A phase: its heading opens and closes the two step cards in it. */
export function PlanPhase({ id, n, tone, icon: Icon, title, summary, status, open, onToggle, children }: {
  id: string
  n: number
  tone: PhaseTone
  icon: LucideIcon
  title: string
  summary: string
  status: { kind: 'done' | 'missing' | 'muted'; label: string }
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const bodyId = `demo-plan-phase-${id}`
  return (
    <section className={cn('overflow-hidden rounded-lg bg-[var(--phase-bg)] shadow-sm', phaseCardClass(n, tone))}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/5"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--phase-chip)] text-xs font-bold text-[var(--phase-chip-text)]">{n}</span>
        <span className={cn('flex shrink-0 items-center gap-1.5 text-sm font-semibold', tone === 'done' ? 'text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100')}><Icon className={cn('h-4 w-4 shrink-0', PHASE_ICON_COLOR)} />{title}</span>
        <span className={cn('min-w-0 flex-1 truncate text-xs text-gray-500 dark:text-gray-400', open && 'invisible')}>{summary}</span>
        <StatusPill kind={status.kind} label={status.label} />
        <ChevronRight className={cn('h-4 w-4 shrink-0 text-gray-400 transition-transform dark:text-gray-500', open && 'rotate-90')} />
      </button>
      {open && (
        <div id={bodyId} className="flex flex-col gap-2 border-t border-dashed border-[var(--phase-dash)] bg-[var(--phase-body)] p-2">
          {children}
        </div>
      )}
    </section>
  )
}

/** One step's card inside a phase, in the phase's color. */
export function PlanCard({ id, n, icon: Icon, title, required, summary, state, open, onToggle, children }: {
  id: string
  n: number
  icon: LucideIcon
  title: string
  required?: boolean
  summary: string
  state: PlanStepState
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const bodyId = `demo-plan-step-${id}`
  return (
    <section id={`demo-plan-${id}`} className={cn('scroll-mt-4 overflow-hidden rounded-lg border bg-white dark:bg-gray-800', open ? 'border-[var(--phase)]' : 'border-gray-200 dark:border-gray-700')}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50"
      >
        <StepDot n={n} state={state} size="sm" />
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Icon className={cn('h-4 w-4', PHASE_ICON_COLOR)} />
          {title}
          {required && (
            <>
              <span className="font-bold text-red-600 dark:text-red-400" aria-hidden="true">*</span>
              <span className="sr-only">{t('admin.form_sections.required_sr')}</span>
            </>
          )}
        </span>
        <span className={cn('min-w-0 flex-1 truncate text-xs text-gray-500 dark:text-gray-400', open && 'invisible')}>{summary}</span>
        <ChevronRight className={cn('h-4 w-4 shrink-0 text-gray-400 transition-transform dark:text-gray-500', open && 'rotate-90')} />
      </button>
      {open && (
        <div id={bodyId} className="border-t border-dashed border-gray-200 px-3 pb-3 pt-3 dark:border-gray-700">
          {children}
        </div>
      )}
    </section>
  )
}

/** The steps' heading, the required legend and one icon that expands or collapses every phase and card. */
export function PlanToolbar({ allOpen, onToggleAll }: { allOpen: boolean; onToggleAll: () => void }) {
  const { t } = useTranslation()
  const label = t(allOpen ? 'admin.form_sections.collapse_all' : 'admin.form_sections.expand_all')
  const Icon = allOpen ? ChevronsDownUp : ChevronsUpDown
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">{t('demos.plan_page.steps_title')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[11px] text-gray-500 dark:text-gray-400">
          <span className="font-bold text-red-600 dark:text-red-400" aria-hidden="true">*</span> {t('admin.form_sections.required_legend')}
        </span>
        <button
          type="button"
          onClick={onToggleAll}
          title={label}
          aria-label={label}
          className={cn('rounded p-1 transition-colors hover:bg-gray-200/60 dark:hover:bg-gray-700/60', THEME_TEXT)}
        >
          <Icon className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
