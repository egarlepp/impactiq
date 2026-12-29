import { useCallback, useMemo, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle, AlertTriangle, BookOpen, BookOpenText, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Flag, Gem, Goal, Info, LibraryBig, LifeBuoy, MessageCircleQuestion, MessagesSquare, Pin, PinOff, Search,
  ShieldQuestion, Sparkles, Swords, X, Link2,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { DiscoveryFoldPanel, RunFoldControls, StoriesFoldPanel, StoryParts } from './DemoRunFolds.js'
import { rescueScore } from '../../../shared/demoContent.js'
import { isRunFoldPanel } from '../../../shared/demoRunFolds.js'
import { scriptHasContent, type DemoPlanUseCase, type DemoUseCaseScript } from '../../../shared/demoUseCases.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import type { DocSearchHit } from '../../../shared/docSources.js'
import type { DemoRunAskResult, DemoRunRescue } from '../../../shared/demoRun.js'
import { DEFAULT_PINNED_PANELS, readPinnedPanels, RUN_PANEL_KEYS, RUN_PINS_STORAGE_KEY, togglePinnedPanel, type RunPanelKey } from '../../../shared/demoRunPanels.js'
import { CARD, WARN_PILL } from './demoUi.js'
import { DocHitCard } from './DocHits.js'
import { THEME_FILL, THEME_SOFT, THEME_TEXT } from './plan/planUi.js'

// The presenter's tools (v1.569.0), one icon per panel. Since v1.636.0 they are
// out of the way until needed: a small Tools button shows when the mouse
// reaches the right edge of the screen (always on a touch screen, and T from
// the keyboard), and turns into the icons in the same spot. A panel opens beside
// them over the step; pinning it keeps it in a column beside the step, which
// only exists while something is pinned, and brings the small button back.
// Nothing is pinned the first time. The pins are the presenter's own, kept in
// the browser. On a narrow screen the icons are a row under the step.

export const RUN_PANEL_ICON: Record<RunPanelKey, ComponentType<{ className?: string }>> = {
  rescue: LifeBuoy,
  objections: ShieldQuestion,
  competitors: Swords,
  discovery: MessageCircleQuestion,
  value: Gem,
  stories: BookOpenText,
  questions: MessagesSquare,
}

export const VALUE_KIND_PILL = {
  business: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200',
  technology: 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200',
} as const

/** The pinned panels, read from the browser once and written back on every change. */
export function usePinnedPanels(): { pinned: RunPanelKey[]; toggle: (panel: RunPanelKey) => void } {
  const [pinned, setPinned] = useState<RunPanelKey[]>(() => {
    try { return readPinnedPanels(window.localStorage.getItem(RUN_PINS_STORAGE_KEY)) } catch { return [...DEFAULT_PINNED_PANELS] }
  })
  const toggle = useCallback((panel: RunPanelKey) => {
    setPinned((prev) => {
      const next = togglePinnedPanel(prev, panel)
      try { window.localStorage.setItem(RUN_PINS_STORAGE_KEY, JSON.stringify(next)) } catch { /* storage is off: the pins last until a reload */ }
      return next
    })
  }, [])
  return { pinned, toggle }
}

export const runPanelId = (panel: RunPanelKey) => `demo-run-panel-${panel}`

/** The small Tools button on the right edge of the screen. It sits in the stage's own margin, so it takes no room from the cards. */
export function RunEdgeButton({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="group absolute inset-y-0 -right-5 w-5">
      <span aria-hidden="true" className="absolute right-0 top-0 h-[78px] w-1 rounded-l bg-[#9db8ff]" />
      <button
        type="button" onClick={onOpen} aria-expanded={false} title={t('demos.run.tools_open')} aria-label={t('demos.run.tools_open')}
        className="absolute right-0 top-0 flex h-[78px] w-5 flex-col items-center justify-center gap-1 rounded-l-lg border border-r-0 border-gray-200 bg-white text-xs font-bold text-[#142d6b] opacity-0 shadow transition-opacity focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white group-hover:opacity-100 dark:border-gray-600 dark:bg-[#d7e0f5] [@media(hover:none)]:opacity-100"
      >
        <ChevronLeft className="h-3.5 w-3.5 shrink-0" /><span className="[writing-mode:vertical-rl]">{t('demos.run.tools')}</span>
      </button>
    </div>
  )
}

/** The tool icons: a column on the right edge of a wide screen (`onFold` puts the small button back), a row on a narrow one. */
export function RunDock({ pinned, open, onPick, onFold }: { pinned: readonly RunPanelKey[]; open: RunPanelKey | null; onPick: (panel: RunPanelKey) => void; onFold?: () => void }) {
  const { t } = useTranslation()
  return (
    <div
      role="toolbar" aria-label={t('demos.run.tools_label')} aria-orientation={onFold ? 'vertical' : 'horizontal'}
      className={cn(CARD, 'flex items-center justify-center gap-1', onFold ? 'absolute -right-5 top-0 z-20 w-[54px] flex-col rounded-l-[10px] rounded-r-none border-r-0 px-1 py-1.5 shadow-xl' : 'flex-row flex-wrap p-1.5')}
    >
      {RUN_PANEL_KEYS.map((key) => {
        const Icon = RUN_PANEL_ICON[key]
        const isPinned = pinned.includes(key)
        const name = t(`demos.run.tab.${key}`)
        const label = isPinned ? t('demos.run.panel_pinned', { name }) : name
        return (
          <button
            key={key} type="button" title={label} aria-label={label} aria-pressed={isPinned ? undefined : open === key} aria-controls={runPanelId(key)} onClick={() => onPick(key)}
            className={cn(
              'relative grid h-10 w-10 shrink-0 place-items-center rounded-md',
              isPinned ? cn(THEME_SOFT, THEME_TEXT) : open === key ? THEME_FILL : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700',
            )}
          >
            <Icon className="h-5 w-5" />
            {isPinned && <Pin className="absolute -right-0.5 -top-0.5 h-3 w-3" aria-hidden="true" />}
          </button>
        )
      })}
      {onFold && (
        <button type="button" onClick={onFold} title={t('demos.run.tools_fold')} aria-label={t('demos.run.tools_fold')} className="grid h-8 w-10 place-items-center border-t border-gray-200 text-gray-500 hover:text-gray-900 dark:border-gray-700 dark:text-gray-400 dark:hover:text-gray-100">
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}

/** A panel's frame: pinned beside the step (an Unpin button) or open as a drawer (Pin and Close). */
export function RunPanelCard({ panel, mode, onPin, onClose, className, children }: {
  panel: RunPanelKey
  mode: 'pinned' | 'drawer'
  onPin: () => void
  /** Drawer only. */
  onClose?: () => void
  className?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const Icon = RUN_PANEL_ICON[panel]
  const name = t(`demos.run.tab.${panel}`)
  const tool = 'rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100'
  return (
    <section id={runPanelId(panel)} aria-label={name} className={cn(CARD, 'scroll-mt-24 p-3', className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100"><Icon className={cn('h-4 w-4 shrink-0', THEME_TEXT)} /><span className="truncate">{name}</span></h3>
        <span className="flex shrink-0 items-center gap-1">
          {isRunFoldPanel(panel) && <RunFoldControls panel={panel} />}
          {mode === 'pinned'
            ? <button type="button" onClick={onPin} title={t('demos.run.unpin')} aria-label={t('demos.run.unpin_named', { name })} className={cn(tool, THEME_TEXT)}><PinOff className="h-3.5 w-3.5" /></button>
            : (
              <>
                <button type="button" onClick={onPin} title={t('demos.run.pin_hint')} className={cn(tool, 'inline-flex items-center gap-1 px-1.5 py-0.5 text-xs')}><Pin className="h-3.5 w-3.5" />{t('demos.run.pin')}</button>
                <button type="button" onClick={onClose} title={t('demos.run.close_panel')} aria-label={t('demos.run.close_panel')} className={tool}><X className="h-4 w-4" /></button>
              </>
            )}
        </span>
      </div>
      {children}
      {mode === 'drawer' && <p className="mt-3 border-t border-gray-200 pt-2 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">{t('demos.run.drawer_hint')}</p>}
    </section>
  )
}

/** A use case's value statements, as the step card and the Value panel list them. */
export function ScriptValues({ values }: { values: DemoUseCaseScript['values'] }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-col gap-1.5">
      {values.map((v) => (
        <li key={v.id} className="flex items-start gap-1.5 text-sm text-gray-700 dark:text-gray-300">
          <span className={cn('mt-0.5 shrink-0 rounded px-1.5 text-[11px] font-semibold', VALUE_KIND_PILL[v.kind])}>{t(`demos.value_kind.${v.kind}`)}</span>
          <span className="min-w-0 break-words">{v.statement}</span>
        </li>
      ))}
    </ul>
  )
}

/** A use case's stories, as the step card's Story fold shows them: Situation, Approach and Result together, side by side where there is room. */
export function ScriptStories({ stories, wide = false }: { stories: DemoUseCaseScript['stories']; wide?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {stories.map((story) => (
        <article key={story.id}>
          <h4 className="break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{story.title}</h4>
          {story.customerProfile && <p className="mb-1.5 text-xs text-gray-500 dark:text-gray-400">{story.customerProfile}</p>}
          <StoryParts story={story} wide={wide} />
        </article>
      ))}
    </div>
  )
}

/** Questions to ask. One tied in Playbooks to a single step (Ask During, v1.584.0) carries the link mark. */
export function ScriptQuestions({ questions }: { questions: readonly { id: string; question: string; linked?: boolean }[] }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-col gap-1">
      {questions.map((q) => (
        <li key={q.id} className="flex items-start gap-1.5 text-sm text-gray-800 dark:text-gray-200">
          {q.linked && <Link2 className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', THEME_TEXT)} role="img" aria-label={t('demos.run.ask_linked')} />}
          <span className="min-w-0 break-words italic">{q.question}</span>
        </li>
      ))}
    </ul>
  )
}

/** Every question of a use case's script: the use case's own, then the ones tied to one of its steps, each once. */
function allScriptQuestions(script: DemoUseCaseScript): { id: string; question: string; linked?: boolean }[] {
  const seen = new Set(script.questions.map((q) => q.id))
  const out: { id: string; question: string; linked?: boolean }[] = [...script.questions]
  for (const q of script.stepQuestions ?? []) {
    if (seen.has(q.id)) continue
    seen.add(q.id)
    out.push({ id: q.id, question: q.question, linked: true })
  }
  return out
}

const SCRIPT_PART: Record<'value' | 'stories' | 'questions', keyof Pick<DemoUseCaseScript, 'values' | 'stories' | 'questions'>> = { value: 'values', stories: 'stories', questions: 'questions' }

/**
 * A script panel: one kind of script content (value statements, stories or questions) for the whole demo, use case
 * by use case in the plan's order, with the use case of the step on screen first.
 */
function ScriptPanel({ panel, scripts, useCases, currentUseCaseId }: {
  panel: 'value' | 'stories' | 'questions'
  scripts: readonly DemoUseCaseScript[]
  useCases: readonly DemoPlanUseCase[]
  currentUseCaseId: string | null
}) {
  const { t } = useTranslation()
  const part = SCRIPT_PART[panel]
  const rows = useCases
    .map((u) => ({ useCase: u, script: scripts.find((s) => s.useCaseId === u.id) }))
    .filter((r): r is { useCase: DemoPlanUseCase; script: DemoUseCaseScript } => !!r.script && scriptHasContent(r.script) && (r.script[part].length > 0 || (panel === 'questions' && (r.script.stepQuestions ?? []).length > 0)))
    .sort((a, b) => Number(b.useCase.id === currentUseCaseId) - Number(a.useCase.id === currentUseCaseId))
  if (rows.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">{t(`demos.run.script_empty_${panel}`)}</p>
  return (
    <div className="flex flex-col gap-3">
      {rows.map(({ useCase, script }) => (
        <div key={useCase.id}>
          <p className="mb-1 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
            <Goal className={cn('h-3.5 w-3.5 shrink-0', THEME_TEXT)} /><span className="min-w-0 break-words">{useCase.title}</span>
            {useCase.id === currentUseCaseId && <span className={cn('rounded px-1.5 text-[11px]', THEME_SOFT, THEME_TEXT)}>{t('demos.run.script_this_step')}</span>}
          </p>
          {panel === 'value' && <ScriptValues values={script.values} />}
          {panel === 'questions' && <ScriptQuestions questions={allScriptQuestions(script)} />}
        </div>
      ))}
    </div>
  )
}

type DocLookup = { state: 'idle' | 'loading' | 'done' | 'error'; hits: DocSearchHit[] }
type AiAnswer = { state: 'idle' | 'loading' } | { state: 'done'; result: DemoRunAskResult } | { state: 'error'; error: string }

function RescuePanel({ demoId, rescue, docs, ask: canAsk, inputRef }: {
  demoId: string
  rescue: DemoRunRescue[]
  /** Copied documentation covers this demo's products, so Find searches it too. */
  docs: boolean
  /** The presenter can ask the AI Assistant for a short answer from what Find shows. */
  ask: boolean
  inputRef: React.RefObject<HTMLInputElement | null>
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [asked, setAsked] = useState<string | null>(null)
  const [browse, setBrowse] = useState(false)
  const [found, setFound] = useState<DocLookup>({ state: 'idle', hits: [] })
  const [ai, setAi] = useState<AiAnswer>({ state: 'idle' })
  // Only the answer to the latest question is shown, whichever request comes back last.
  const asking = useRef(0)
  // The answers are already the ones for this demo's products; plain word matching, best three.
  const matches = useMemo(() => (asked
    ? rescue.map((entry) => ({ entry, score: rescueScore(entry, asked) })).filter((m) => m.score > 0).sort((a, b) => b.score - a.score).slice(0, 3)
    : []), [rescue, asked])
  const ask = (e: FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (!q) return
    setAsked(q)
    // A new question drops the AI answer to the last one, and any answer still on its way.
    const turn = ++asking.current
    setAi({ state: 'idle' })
    if (!docs) return
    // The documentation is searched on the server (full-text search, no AI), once per click of Find.
    setFound({ state: 'loading', hits: [] })
    void api.get<DocSearchHit[]>(`/api/demos/${encodeURIComponent(demoId)}/run/docs?q=${encodeURIComponent(q)}`).then((res) => {
      if (turn !== asking.current) return
      setFound(res.data ? { state: 'done', hits: res.data } : { state: 'error', hits: [] })
    })
  }

  // One AI call per click of Ask AI, for the question Find last ran, and never on its own.
  const askAi = () => {
    if (!asked || ai.state === 'loading') return
    const turn = asking.current
    setAi({ state: 'loading' })
    void api.post<DemoRunAskResult>(`/api/demos/${encodeURIComponent(demoId)}/run/ask`, { q: asked }).then((res) => {
      if (turn !== asking.current) return
      setAi(res.data ? { state: 'done', result: res.data } : { state: 'error', error: res.error ?? 'errors.network' })
    })
  }

  if (rescue.length === 0 && !docs) return <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.rescue_empty')}</p>
  // Offered once Find has something to read: a saved answer or a documentation passage.
  const canAskNow = canAsk && !!asked && found.state !== 'loading' && (matches.length > 0 || found.hits.length > 0)
  const nothing = !!asked && matches.length === 0 && (!docs || (found.state === 'done' && found.hits.length === 0))
  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={ask} className="flex gap-2">
        <Input ref={inputRef} value={query} maxLength={300} placeholder={t('demos.run.rescue_placeholder')} aria-label={t('demos.run.rescue_placeholder')} onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" size="sm"><Search className="h-3.5 w-3.5" />{t('demos.run.rescue_find')}</Button>
      </form>
      {nothing && <p className="text-sm text-gray-500 dark:text-gray-400">{t(docs ? 'demos.run.rescue_none_docs' : 'demos.run.rescue_none')}</p>}
      {canAskNow && (
        <section className="flex flex-col gap-2 rounded-lg border border-violet-200 bg-violet-50/60 p-3 dark:border-violet-900 dark:bg-violet-950/30" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-violet-800 dark:text-violet-200">
              <Sparkles className="h-3.5 w-3.5" />{t('demos.run.rescue_ai_title')}
            </h3>
            <Button type="button" size="sm" variant="outline" disabled={ai.state === 'loading'} title={t('demos.run.rescue_ai_hint')} onClick={askAi}>
              {ai.state === 'loading' ? <Spinner className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
              {t(ai.state === 'loading' ? 'demos.run.rescue_ai_loading' : ai.state === 'done' || ai.state === 'error' ? 'demos.run.rescue_ai_again' : 'demos.run.rescue_ai_ask')}
            </Button>
          </div>
          {ai.state === 'idle' && <p className="text-xs text-gray-600 dark:text-gray-400">{t('demos.run.rescue_ai_hint')}</p>}
          {ai.state === 'error' && <p className="flex items-start gap-2 text-sm text-rose-700 dark:text-rose-300"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t(ai.error)}</p>}
          {ai.state === 'done' && (
            <>
              {!ai.result.covered && <p className="flex items-start gap-2 text-xs font-medium text-amber-800 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('demos.run.rescue_ai_uncovered')}</p>}
              <p className="whitespace-pre-wrap text-sm text-gray-900 dark:text-gray-100">{ai.result.answer}</p>
              {ai.result.sources.length > 0 && (
                <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
                  <li className="font-medium">{t('demos.run.rescue_ai_sources')}</li>
                  {ai.result.sources.map((s, i) => (
                    <li key={`${i}:${s.title}`}>
                      {s.url
                        ? <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-700 hover:underline dark:text-indigo-300"><ExternalLink className="h-3 w-3" />{s.title}</a>
                        : <span className="inline-flex items-center gap-1"><LifeBuoy className="h-3 w-3" />{s.title}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-gray-500 dark:text-gray-400">{t('demos.run.rescue_ai_check')}</p>
            </>
          )}
        </section>
      )}
      {matches.map(({ entry }) => (
        <div key={entry.id} className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{entry.question}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{entry.answer}</p>
        </div>
      ))}
      {docs && asked && found.state !== 'idle' && !nothing && (
        <section className="flex flex-col gap-2" aria-live="polite">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            <LibraryBig className="h-3.5 w-3.5" />{t('demos.run.rescue_docs_title')}
          </h3>
          {found.state === 'loading' && <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400"><Spinner className="h-3.5 w-3.5" />{t('demos.run.rescue_docs_loading')}</div>}
          {found.state === 'error' && <p className="flex items-center gap-2 text-sm text-rose-700 dark:text-rose-300"><AlertCircle className="h-3.5 w-3.5 shrink-0" />{t('demos.run.rescue_docs_error')}</p>}
          {found.state === 'done' && found.hits.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.rescue_docs_none')}</p>}
          {found.hits.map((hit) => <DocHitCard key={hit.chunkId} hit={hit} />)}
        </section>
      )}
      {rescue.length > 0 && (
        <button type="button" onClick={() => setBrowse((b) => !b)} aria-expanded={browse} className="inline-flex items-center gap-1 self-start text-sm text-indigo-700 hover:underline dark:text-indigo-300">
          <BookOpen className="h-3.5 w-3.5" />{browse ? t('demos.run.rescue_hide') : t('demos.run.rescue_browse', { count: rescue.length })}
        </button>
      )}
      {browse && (
        <ul className="flex flex-col gap-2">
          {rescue.map((r) => (
            <li key={r.id}>
              <details className="rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-700">
                <summary className="cursor-pointer font-medium text-gray-900 dark:text-gray-100">{r.question}</summary>
                <p className="mt-1 whitespace-pre-wrap text-gray-700 dark:text-gray-300">{r.answer}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A row that opens to show its answer. */
function Fold({ title, open, onToggle, children }: { title: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-sm font-medium text-gray-900 dark:text-gray-100">
        <span className="min-w-0 break-words">{title}</span>
        <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="px-3 pb-3">{children}</div>}
    </div>
  )
}

function ObjectionsPanel({ demo }: { demo: DemoDetail }) {
  const { t } = useTranslation()
  const [openId, setOpenId] = useState<string | null>(null)
  if (demo.objections.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.objections_empty')}</p>
  return (
    <div className="flex flex-col gap-2">
      {demo.objections.map((o) => (
        <Fold key={o.id} title={o.question} open={openId === o.id} onToggle={() => setOpenId(openId === o.id ? null : o.id)}>
          <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{o.answer}</p>
        </Fold>
      ))}
    </div>
  )
}

function CompetitorsPanel({ demo, mentioned, onToggleMentioned }: { demo: DemoDetail; mentioned: readonly string[]; onToggleMentioned: (id: string) => void }) {
  const { t } = useTranslation()
  const [openId, setOpenId] = useState<string | null>(null)
  const several = demo.products.length > 1
  const productName = useMemo(() => new Map(demo.products.map((p) => [p.id, p.name])), [demo.products])
  if (demo.competitors.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.run.competitors_empty')}</p>
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-gray-500 dark:text-gray-400">{t('demos.run.mentioned_hint')}</p>
      {demo.competitors.map((c) => {
        const isMentioned = mentioned.includes(c.id)
        return (
          <Fold
            key={c.id} open={openId === c.id || isMentioned} onToggle={() => setOpenId(openId === c.id ? null : c.id)}
            title={<span className="flex flex-wrap items-center gap-1.5">{c.competitor}{several && <span className="text-xs font-normal text-gray-500 dark:text-gray-400">{c.productId === null ? t('demos.all_products') : productName.get(c.productId)}</span>}{isMentioned && <span className={WARN_PILL}><Flag className="h-3 w-3" />{t('demos.run.mentioned')}</span>}</span>}
          >
            <ul className="flex flex-col gap-2">
              {c.points.map((p, j) => (
                <li key={j} className="text-sm text-gray-700 dark:text-gray-300">
                  <span className="font-medium text-gray-900 dark:text-gray-100">{p.headline}</span>
                  {p.detail && <span className="block text-gray-500 dark:text-gray-400">{p.detail}</span>}
                </li>
              ))}
            </ul>
            <Button size="sm" variant={isMentioned ? 'secondary' : 'outline'} className="mt-2" aria-pressed={isMentioned} onClick={() => onToggleMentioned(c.id)}>
              <Flag className="h-3.5 w-3.5" />{t(isMentioned ? 'demos.run.unmark_mentioned' : 'demos.run.mark_mentioned')}
            </Button>
          </Fold>
        )
      })}
    </div>
  )
}

/** What a panel shows, the same whether it is pinned or open as a drawer. */
export function RunPanelBody({ panel, demo, rescue, docs, ask, scripts, currentUseCaseId, currentStep, mentioned, onToggleMentioned, rescueInput }: {
  panel: RunPanelKey
  demo: DemoDetail
  rescue: DemoRunRescue[]
  docs: boolean
  ask: boolean
  scripts: readonly DemoUseCaseScript[]
  /** The use case of the step on screen, listed first in the script panels. */
  currentUseCaseId: string | null
  /** The step on screen, whose discovery questions are marked and opened. */
  currentStep: { id: string; productId: string | null; title: string; useCaseId?: string | null } | null
  mentioned: readonly string[]
  onToggleMentioned: (id: string) => void
  rescueInput: React.RefObject<HTMLInputElement | null>
}) {
  if (panel === 'rescue') return <RescuePanel demoId={demo.id} rescue={rescue} docs={docs} ask={ask} inputRef={rescueInput} />
  if (panel === 'objections') return <ObjectionsPanel demo={demo} />
  if (panel === 'competitors') return <CompetitorsPanel demo={demo} mentioned={mentioned} onToggleMentioned={onToggleMentioned} />
  if (panel === 'discovery') return <DiscoveryFoldPanel demo={demo} currentStep={currentStep} />
  if (panel === 'stories') return <StoriesFoldPanel demo={demo} scripts={scripts} useCases={demo.useCases} currentUseCaseId={currentUseCaseId} />
  return <ScriptPanel panel={panel} scripts={scripts} useCases={demo.useCases} currentUseCaseId={currentUseCaseId} />
}
