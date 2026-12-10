import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Flag, GalleryHorizontalEnd, Goal, Info, Link2, ListOrdered, MapPin, Route, TextSearch, Trophy,
} from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { groupOpenQuestions, type DiscoveryImpactType } from '../../../shared/demoContent.js'
import {
  discoveryQuestionsForStep, readFoldViews, readRunTicks, RUN_FOLD_VIEW_STORAGE_KEY, RUN_TICKS_STORAGE_PREFIX, toggleTick, writeRunTicks,
  type RunFoldPanel, type RunFoldView, type StepQuestionMatch,
} from '../../../shared/demoRunFolds.js'
import { scriptHasContent, type DemoPlanUseCase, type DemoUseCaseScript } from '../../../shared/demoUseCases.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import { THEME_SOFT, THEME_TEXT } from './plan/planUi.js'

// The presenter's Discovery and Stories panels (v1.572.0): numbered rows that fold open, or one item
// at a time, picked with an icon toggle in the panel's header; an icon toggle beside it opens or folds
// every row. Each question can be ticked Asked and each story Told. The view is kept per panel in the
// browser and the ticks per run, like the pins; nothing is sent to the server.

type Story = DemoUseCaseScript['stories'][number]

// ── The panels' shared state: the views (stored), which rows are open (this page only) ──────────────

type FoldState = { views: Record<RunFoldPanel, RunFoldView>; open: Record<RunFoldPanel, ReadonlySet<string>>; keys: Record<RunFoldPanel, readonly string[]> }

const readStoredViews = (): Record<RunFoldPanel, RunFoldView> => {
  try { return readFoldViews(window.localStorage.getItem(RUN_FOLD_VIEW_STORAGE_KEY)) } catch { return readFoldViews(null) }
}
let foldState: FoldState | null = null
const listeners = new Set<() => void>()
const getFoldState = (): FoldState => (foldState ??= { views: readStoredViews(), open: { discovery: new Set(), stories: new Set() }, keys: { discovery: [], stories: [] } })
const setFoldState = (next: FoldState) => { foldState = next; for (const l of listeners) l() }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
const useFoldState = () => useSyncExternalStore(subscribe, getFoldState, getFoldState)

function setView(panel: RunFoldPanel, view: RunFoldView) {
  const s = getFoldState()
  const views = { ...s.views, [panel]: view }
  try { window.localStorage.setItem(RUN_FOLD_VIEW_STORAGE_KEY, JSON.stringify(views)) } catch { /* storage is off: the view lasts until a reload */ }
  setFoldState({ ...s, views })
}
function setOpen(panel: RunFoldPanel, keys: Iterable<string>, open: boolean) {
  const s = getFoldState()
  const next = new Set(s.open[panel])
  for (const k of keys) { if (open) next.add(k); else next.delete(k) }
  setFoldState({ ...s, open: { ...s.open, [panel]: next } })
}
function setKeys(panel: RunFoldPanel, keys: readonly string[]) {
  const s = getFoldState()
  if (s.keys[panel].length === keys.length && s.keys[panel].every((k, i) => k === keys[i])) return
  setFoldState({ ...s, keys: { ...s.keys, [panel]: keys } })
}

/** The rows of a panel: registers them for Expand all, and opens `openNow` each time that list changes (the step on screen). */
function useFoldRows(panel: RunFoldPanel, keys: readonly string[], openNow: readonly string[]) {
  const state = useFoldState()
  const keysId = keys.join('\n')
  const openId = openNow.join('\n')
  useEffect(() => { setKeys(panel, keysId === '' ? [] : keysId.split('\n')) }, [panel, keysId])
  useEffect(() => { if (openId !== '') setOpen(panel, openId.split('\n'), true) }, [panel, openId])
  const open = state.open[panel]
  return { isOpen: (key: string) => open.has(key), toggle: (key: string) => setOpen(panel, [key], !open.has(key)), view: state.views[panel] }
}

/** Asked / Told ticks for one run of a demo, kept in the browser. */
function useRunTicks(demoId: string, runStartedAt: string | null) {
  const storageKey = RUN_TICKS_STORAGE_PREFIX + demoId
  const read = useCallback(() => {
    try { return readRunTicks(window.localStorage.getItem(storageKey), runStartedAt) } catch { return [] }
  }, [storageKey, runStartedAt])
  const [ticks, setTicks] = useState<string[]>(read)
  useEffect(() => { setTicks(read()) }, [read])
  const toggle = useCallback((key: string) => {
    setTicks((prev) => {
      const next = toggleTick(prev, key)
      if (runStartedAt) { try { window.localStorage.setItem(storageKey, writeRunTicks(runStartedAt, next)) } catch { /* the ticks last until a reload */ } }
      return next
    })
  }, [storageKey, runStartedAt])
  return { ticked: (key: string) => ticks.includes(key), toggle }
}

// ── The header's icon toggles ─────────────────────────────────────────────────────────────────────

const TOOL = 'rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100'

/** The view toggle and Expand / Collapse all, for the Discovery and Stories panels' headers. */
export function RunFoldControls({ panel }: { panel: RunFoldPanel }) {
  const { t } = useTranslation()
  const state = useFoldState()
  const view = state.views[panel]
  const keys = state.keys[panel]
  const allOpen = keys.length > 0 && keys.every((k) => state.open[panel].has(k))
  const viewButton = (v: RunFoldView, Icon: typeof ListOrdered, label: string) => (
    <button
      type="button" onClick={() => setView(panel, v)} aria-pressed={view === v} title={label} aria-label={label}
      className={cn('rounded p-1', view === v ? cn('bg-white shadow-sm dark:bg-gray-900', THEME_TEXT) : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100')}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  )
  const allLabel = t(allOpen ? 'demos.run.folds.collapse_all' : 'demos.run.folds.expand_all')
  return (
    <>
      <span role="group" aria-label={t('demos.run.folds.view')} className="flex rounded-md bg-gray-100 p-0.5 dark:bg-gray-700">
        {viewButton('rows', ListOrdered, t('demos.run.folds.view_rows'))}
        {viewButton('one', GalleryHorizontalEnd, t('demos.run.folds.view_one'))}
      </span>
      {view === 'rows' && keys.length > 0 && (
        <button type="button" onClick={() => setOpen(panel, keys, !allOpen)} title={allLabel} aria-label={allLabel} className={TOOL}>
          {allOpen ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}
        </button>
      )}
    </>
  )
}

// ── Pieces ────────────────────────────────────────────────────────────────────────────────────────

const IMPACT: Record<DiscoveryImpactType, { icon: typeof Info; text: string; pill: string }> = {
  ok: { icon: CheckCircle2, text: 'text-emerald-600 dark:text-emerald-400', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800' },
  warn: { icon: AlertTriangle, text: 'text-amber-600 dark:text-amber-400', pill: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800' },
  info: { icon: Info, text: 'text-sky-600 dark:text-sky-400', pill: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-800' },
}

function StepTag({ match }: { match?: StepQuestionMatch }) {
  const { t } = useTranslation()
  // A question says why it is here: tied to the step in Playbooks, or picked by its wording (v1.584.0).
  const Mark = match === 'linked' ? Link2 : match === 'matched' ? TextSearch : null
  const why = match === 'linked' ? t('demos.run.ask_linked') : match === 'matched' ? t('demos.run.ask_matched') : undefined
  return (
    <span className={cn('inline-flex items-center gap-1 rounded px-1.5 text-[11px] font-medium', THEME_SOFT, THEME_TEXT)} title={why}>
      {Mark && <Mark className="h-3 w-3" role="img" aria-label={why} />}{t('demos.run.script_this_step')}
    </span>
  )
}

/** The row's number, a check once it is ticked. */
function RowNumber({ n, ticked }: { n: number; ticked: boolean }) {
  return (
    <span className={cn(
      'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums',
      ticked ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
    )}>
      {ticked ? <Check className="h-3 w-3" aria-hidden /> : n}
    </span>
  )
}

function Tick({ label, checked, onChange, name }: { label: string; checked: boolean; onChange: () => void; name: string }) {
  return (
    <label className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700" title={`${label}: ${name}`}>
      <input type="checkbox" checked={checked} onChange={onChange} className="h-3.5 w-3.5 accent-[var(--color-primary-light,#2563eb)]" aria-label={`${label}: ${name}`} />
      {label}
    </label>
  )
}

/** A numbered row that folds open, with its tick outside the toggle so it works with the row closed. */
function FoldRow({ n, title, meta, open, onToggle, tick, ticked, highlight, children }: {
  n: number; title: ReactNode; meta?: ReactNode; open: boolean; onToggle: () => void; tick: ReactNode; ticked: boolean; highlight: boolean; children: ReactNode
}) {
  return (
    <div className={cn('rounded-md transition-opacity', open && highlight && THEME_SOFT, ticked && 'opacity-60')}>
      <div className="flex items-start gap-1">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-1.5 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50">
          <RowNumber n={n} ticked={ticked} />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-[15px] font-semibold leading-snug text-gray-900 dark:text-gray-100">{title}</span>
            {meta && <span className="mt-1 flex flex-wrap items-center gap-1.5">{meta}</span>}
          </span>
          <ChevronDown className={cn('mt-1 h-4 w-4 shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />
        </button>
        <span className="pt-2">{tick}</span>
      </div>
      {open && <div className="pb-2 pl-8 pr-1.5">{children}</div>}
    </div>
  )
}

/** One item at a time: back and next, the item, and a numbered index to jump to any of them. */
function Pager({ items, label, render }: {
  items: readonly { key: string; title: string; ticked: boolean; tick: ReactNode; tag?: ReactNode }[]
  label: (n: number, total: number) => string
  render: (i: number) => ReactNode
}) {
  const { t } = useTranslation()
  const [at, setAt] = useState(0)
  const i = Math.min(at, items.length - 1)
  const item = items[i]
  if (!item) return null
  const go = (next: number) => setAt((next + items.length) % items.length)
  const nav = 'rounded border border-gray-200 p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:border-gray-600 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100'
  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <button type="button" onClick={() => go(i - 1)} title={t('demos.run.folds.previous')} aria-label={t('demos.run.folds.previous')} className={nav}><ChevronLeft className="h-3.5 w-3.5" /></button>
        <span className="tabular-nums" aria-live="polite">{label(i + 1, items.length)}</span>
        <button type="button" onClick={() => go(i + 1)} title={t('demos.run.folds.next')} aria-label={t('demos.run.folds.next')} className={nav}><ChevronRight className="h-3.5 w-3.5" /></button>
        {item.tag}
        <span className="ml-auto">{item.tick}</span>
      </div>
      <div className={cn('transition-opacity', item.ticked && 'opacity-60')}>{render(i)}</div>
      <ol className="mt-3 border-t border-gray-200 pt-2 dark:border-gray-700">
        {items.map((it, k) => (
          <li key={it.key}>
            <button
              type="button" onClick={() => setAt(k)} aria-current={k === i ? 'step' : undefined}
              className={cn('flex w-full items-start gap-2 rounded px-1 py-1 text-left text-xs', k === i ? cn('font-semibold', THEME_SOFT, THEME_TEXT) : 'text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-700/50')}
            >
              <RowNumber n={k + 1} ticked={it.ticked} />
              <span className="min-w-0 break-words pt-0.5">{it.title}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}

const STORY_PARTS = [['situation', Flag], ['approach', Route], ['result', Trophy]] as const

/** A story's Situation, Approach and Result, always all three together. `wide` sets them side by side. */
export function StoryParts({ story, wide = false, large = false }: { story: Story; wide?: boolean; large?: boolean }) {
  const { t } = useTranslation()
  const parts = STORY_PARTS.filter(([f]) => story[f].trim() !== '')
  if (parts.length === 0) return null
  return (
    <dl className={cn('grid grid-cols-1 gap-2', wide && 'md:grid-cols-3')}>
      {parts.map(([f, Icon]) => (
        <div key={f} className={cn('rounded-md border-l-2 px-2.5 py-1.5', f === 'result' ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30' : 'border-gray-300 bg-gray-50 dark:border-gray-600 dark:bg-gray-900/50')}>
          <dt className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"><Icon className="h-3 w-3" aria-hidden />{t(`demos.story.${f}`)}</dt>
          <dd className={cn('whitespace-pre-wrap break-words leading-snug text-gray-800 dark:text-gray-200', large ? 'text-sm' : 'text-[13px]')}>{story[f]}</dd>
        </div>
      ))}
    </dl>
  )
}

// ── Discovery ─────────────────────────────────────────────────────────────────────────────────────

export function DiscoveryFoldPanel({ demo, currentStep }: { demo: DemoDetail; currentStep: { id: string; productId: string | null; title: string; useCaseId?: string | null } | null }) {
  const { t } = useTranslation()
  const ticks = useRunTicks(demo.id, demo.runStartedAt)
  const choice = useMemo(() => demo.discovery.filter((q) => q.kind !== 'open'), [demo.discovery])
  const openGroups = useMemo(() => groupOpenQuestions(demo.discovery), [demo.discovery])
  const forStep = useMemo(() => discoveryQuestionsForStep(currentStep, demo.discovery), [currentStep, demo.discovery])
  const keys = useMemo(() => choice.map((q) => q.id), [choice])
  const openNow = useMemo(() => choice.filter((q) => forStep.has(q.id)).map((q) => q.id), [choice, forStep])
  const rows = useFoldRows('discovery', keys, openNow)
  if (demo.discovery.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.discovery_empty')}</p>

  const asked = t('demos.run.folds.asked')
  const plannedOf = (q: (typeof choice)[number]) => q.options.find((o) => o.label === demo.discoveryAnswers[q.id]) ?? null
  const plannedTag = (q: (typeof choice)[number]) => {
    const p = plannedOf(q)
    if (!p) return <span className="text-[11px] text-gray-400 dark:text-gray-500">{t('demos.run.folds.not_planned')}</span>
    const Impact = IMPACT[p.impactType].icon
    return <span className={cn('inline-flex items-center gap-1 rounded px-1.5 text-[11px] font-medium ring-1', IMPACT[p.impactType].pill)}><Impact className="h-3 w-3" aria-hidden />{t('demos.run.folds.planned', { answer: p.label })}</span>
  }
  const answers = (q: (typeof choice)[number], large: boolean) => {
    const planned = plannedOf(q)
    return (
      <>
        {q.hint && <p className={cn('mb-1.5 text-gray-500 dark:text-gray-400', large ? 'text-[13px]' : 'text-xs')}>{q.hint}</p>}
        <ul className="flex flex-col gap-1">
          {q.options.map((o) => {
            const Impact = IMPACT[o.impactType].icon
            const isPlanned = o === planned
            return (
              <li key={o.label} className={cn('flex items-start gap-2 rounded-md px-1.5 py-1', large ? 'text-sm' : 'text-[13px]', isPlanned && 'bg-white ring-1 ring-[color-mix(in_srgb,var(--color-primary-light,#2563eb)_40%,white)] dark:bg-gray-900 dark:ring-[color-mix(in_srgb,var(--color-primary-dark,#3b82f6)_50%,#1f2937)]')}>
                <Impact className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', IMPACT[o.impactType].text)} aria-hidden />
                <span className="min-w-0 flex-1"><span className="font-semibold text-gray-900 dark:text-gray-100">{o.label}</span>{o.impactText && <span className="block text-gray-600 dark:text-gray-400">{o.impactText}</span>}</span>
                {isPlanned && <span className={cn('shrink-0 text-[11px] font-medium', THEME_TEXT)}>{t('demos.run.folds.planned_short')}</span>}
              </li>
            )
          })}
        </ul>
      </>
    )
  }
  const openItems = openGroups.flatMap((g) => g.items.map((q) => ({ q, group: g.label })))
  const tickFor = (id: string, name: string) => <Tick label={asked} name={name} checked={ticks.ticked(`q:${id}`)} onChange={() => ticks.toggle(`q:${id}`)} />
  const openHeading = (label: string) => (label ? t('demos.run.folds.open_group', { group: label }) : t('demos.sheet.open_questions'))

  if (rows.view === 'one') {
    const items = [
      ...choice.map((q) => ({ key: q.id, title: q.question, ticked: ticks.ticked(`q:${q.id}`), tick: tickFor(q.id, q.question), tag: forStep.has(q.id) ? <StepTag match={forStep.get(q.id)} /> : undefined })),
      ...openItems.map(({ q }) => ({ key: q.id, title: q.question, ticked: ticks.ticked(`q:${q.id}`), tick: tickFor(q.id, q.question), tag: forStep.has(q.id) ? <StepTag match={forStep.get(q.id)} /> : undefined })),
    ]
    return (
      <Pager
        items={items} label={(n, total) => t('demos.run.folds.question_of', { n, total })}
        render={(i) => {
          const q = choice[i]
          if (q) return <><p className="break-words text-lg font-semibold leading-snug text-gray-900 dark:text-gray-100">{q.question}</p><div className="mb-2 mt-1">{plannedTag(q)}</div>{answers(q, true)}</>
          const o = openItems[i - choice.length]!
          return <><p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{openHeading(o.group)}</p><p className="mt-1 break-words text-lg italic leading-snug text-gray-900 dark:text-gray-100">{o.q.question}</p>{o.q.hint && <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400">{o.q.hint}</p>}</>
        }}
      />
    )
  }

  // Every question keeps the number of its place in the whole list, wherever it is drawn.
  const numberOf = new Map<string, number>([...choice.map((q) => q.id), ...openItems.map((o) => o.q.id)].map((id, i) => [id, i + 1]))
  const choiceRow = (q: (typeof choice)[number]) => (
    <FoldRow
      key={q.id} n={numberOf.get(q.id) ?? 0} title={q.question} open={rows.isOpen(q.id)} onToggle={() => rows.toggle(q.id)} highlight={forStep.has(q.id)}
      meta={<>{forStep.has(q.id) && <StepTag match={forStep.get(q.id)} />}{plannedTag(q)}</>}
      ticked={ticks.ticked(`q:${q.id}`)} tick={tickFor(q.id, q.question)}
    >
      {answers(q, false)}
    </FoldRow>
  )
  const openRow = (q: (typeof openItems)[number]['q']) => {
    const ticked = ticks.ticked(`q:${q.id}`)
    return (
      <div key={q.id} className={cn('flex items-start gap-2 rounded-md px-1.5 py-1.5 transition-opacity', ticked && 'opacity-60')}>
        <RowNumber n={numberOf.get(q.id) ?? 0} ticked={ticked} />
        <span className="min-w-0 flex-1 text-sm leading-snug text-gray-800 dark:text-gray-200">
          <span className="break-words italic">{q.question}</span>
          {forStep.has(q.id) && <span className="ml-1.5 align-middle"><StepTag match={forStep.get(q.id)} /></span>}
          {q.hint && <span className="block text-xs text-gray-500 dark:text-gray-400">{q.hint}</span>}
        </span>
        {tickFor(q.id, q.question)}
      </div>
    )
  }
  const HEAD = 'px-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
  const RULE = 'mt-2 border-t border-gray-200 pt-2 dark:border-gray-700'
  // The step's questions come first: the ones tied to it in Playbooks, then the ones its wording picked.
  const nowChoice = choice.filter((q) => forStep.has(q.id))
  const nowOpen = openItems.filter((o) => forStep.has(o.q.id)).map((o) => o.q)
  const hasNow = nowChoice.length + nowOpen.length > 0
  const restChoice = choice.filter((q) => !forStep.has(q.id))
  const restGroups = openGroups.map((g) => ({ label: g.label, items: g.items.filter((q) => !forStep.has(q.id)) })).filter((g) => g.items.length > 0)
  return (
    <div className="flex flex-col">
      {hasNow && (
        <div>
          <p className={cn(HEAD, 'flex items-center gap-1', THEME_TEXT)}><MapPin className="h-3 w-3" aria-hidden />{t('demos.run.ask_this_step', { count: nowChoice.length + nowOpen.length })}</p>
          {[...nowChoice.filter((q) => forStep.get(q.id) === 'linked').map(choiceRow), ...nowOpen.map(openRow), ...nowChoice.filter((q) => forStep.get(q.id) !== 'linked').map(choiceRow)]}
        </div>
      )}
      {hasNow && restChoice.length > 0 && <p className={cn(HEAD, RULE)}>{t('demos.run.ask_other', { count: restChoice.length })}</p>}
      {restChoice.map(choiceRow)}
      {restGroups.map((g) => (
        <div key={g.label} className={cn((hasNow || restChoice.length > 0) && RULE)}>
          <p className={HEAD}>{openHeading(g.label)}</p>
          {g.items.map(openRow)}
        </div>
      ))}
    </div>
  )
}

// ── Stories ───────────────────────────────────────────────────────────────────────────────────────

/** The demo's stories, use case by use case in the plan's order, the step's use case first. */
export function StoriesFoldPanel({ demo, scripts, useCases, currentUseCaseId }: {
  demo: DemoDetail; scripts: readonly DemoUseCaseScript[]; useCases: readonly DemoPlanUseCase[]; currentUseCaseId: string | null
}) {
  const { t } = useTranslation()
  const ticks = useRunTicks(demo.id, demo.runStartedAt)
  const groups = useMemo(() => useCases
    .map((u) => ({ useCase: u, script: scripts.find((s) => s.useCaseId === u.id) }))
    .filter((r): r is { useCase: DemoPlanUseCase; script: DemoUseCaseScript } => !!r.script && scriptHasContent(r.script) && r.script.stories.length > 0)
    .sort((a, b) => Number(b.useCase.id === currentUseCaseId) - Number(a.useCase.id === currentUseCaseId)), [scripts, useCases, currentUseCaseId])
  const flat = useMemo(() => groups.flatMap((g) => g.script.stories.map((story) => ({ key: `${g.useCase.id}:${story.id}`, story, useCase: g.useCase }))), [groups])
  const keys = useMemo(() => flat.map((f) => f.key), [flat])
  const openNow = useMemo(() => flat.filter((f) => f.useCase.id === currentUseCaseId).map((f) => f.key), [flat, currentUseCaseId])
  const rows = useFoldRows('stories', keys, openNow)
  if (flat.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.script_empty_stories')}</p>

  const told = t('demos.run.folds.told')
  const tickFor = (story: Story) => <Tick label={told} name={story.title} checked={ticks.ticked(`s:${story.id}`)} onChange={() => ticks.toggle(`s:${story.id}`)} />
  const useCaseLine = (u: DemoPlanUseCase) => (
    <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-gray-600 dark:text-gray-300"><Goal className={cn('h-3.5 w-3.5 shrink-0', THEME_TEXT)} aria-hidden /><span className="min-w-0 break-words">{u.title}</span></span>
  )

  if (rows.view === 'one') {
    return (
      <Pager
        items={flat.map((f) => ({ key: f.key, title: f.story.title, ticked: ticks.ticked(`s:${f.story.id}`), tick: tickFor(f.story), tag: f.useCase.id === currentUseCaseId ? <StepTag /> : undefined }))}
        label={(n, total) => t('demos.run.folds.story_of', { n, total })}
        render={(i) => {
          const f = flat[i]!
          return (
            <>
              {useCaseLine(f.useCase)}
              <p className="mt-1 break-words text-lg font-semibold leading-snug text-gray-900 dark:text-gray-100">{f.story.title}</p>
              {f.story.customerProfile && <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">{f.story.customerProfile}</p>}
              <StoryParts story={f.story} large />
            </>
          )
        }}
      />
    )
  }

  let n = 0
  return (
    <div className="flex flex-col gap-2">
      {groups.map((g) => (
        <div key={g.useCase.id}>
          <p className="mb-0.5 flex flex-wrap items-center gap-1.5 px-1.5">{useCaseLine(g.useCase)}{g.useCase.id === currentUseCaseId && <StepTag />}</p>
          {g.script.stories.map((story) => {
            n += 1
            const key = `${g.useCase.id}:${story.id}`
            return (
              <FoldRow
                key={key} n={n} title={story.title} open={rows.isOpen(key)} onToggle={() => rows.toggle(key)} highlight={g.useCase.id === currentUseCaseId}
                meta={story.customerProfile ? <span className="text-xs text-gray-500 dark:text-gray-400">{story.customerProfile}</span> : undefined}
                ticked={ticks.ticked(`s:${story.id}`)} tick={tickFor(story)}
              >
                <StoryParts story={story} />
              </FoldRow>
            )
          })}
        </div>
      ))}
    </div>
  )
}
