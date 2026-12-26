import { useEffect, useMemo, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PLAYBOOK_PRODUCTS_PATH } from '../../lib/playbookSections.js'
import { Boxes,
  AlertCircle, AlertTriangle, ArrowDown, ArrowUp, BookOpenText, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleDashed, Clock, Flag, Gem, Goal,
  Layers, ListChecks, ListOrdered, MessageSquareText, MessagesSquare, MousePointerClick, Package, Pencil, Play, Plus, Target, Trash2,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { ApprovalButton, ApprovalPills, UserCreatedGroup, canDelete, canEdit, isApproved, saveApproval, splitApproved } from './demoContent/ContentApproval.js'
import { DemoStepDialog } from './demoContent/DemoStepDialog.js'
import { DemoUseCaseDialog, type UseCaseLibraries } from './demoContent/DemoUseCaseDialog.js'
import { PlaybookListCard } from './demoContent/PlaybookCard.js'
import { MUTED_PILL, PILL } from './demoContent/ProductContentShell.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import { CardBar } from '../ui/card-bar.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import { SingleSelect } from '../ui/single-select.js'
import { ALL_PRODUCTS_ID } from '../../../shared/demoContent.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import type { ContentApproval } from '../../../shared/demoApproval.js'
import type { StepRole } from '../../../shared/demoPlan.js'
import type { DemoOutcome } from '../../../shared/demoContent.js'
import { libraryItemsForProducts, type DemoOpenQuestion, type DemoStory, type DemoValueStatement } from '../../../shared/demoScriptLibrary.js'
import { DEMO_STEPS_PER_PRODUCT_MAX, summarizeDemoSteps, type DemoStep } from '../../../shared/demoSteps.js'
import { USE_CASES_PER_PRODUCT_MAX, emptyUseCaseSections, useCaseTime, type DemoUseCase } from '../../../shared/demoUseCases.js'
import type { ProductDemoStatus } from '../../../shared/demos.js'
import { PlaybookIntro } from './demoContent/PlaybookIntro.js'

// Playbooks → Build The Script → Use Cases (v1.547.0, docs/demos.md; the Demo
// Steps page before). Pick a product, then tell its demo as use cases, each
// with the end in mind: the goal, the value, the steps that show it, a story
// and the questions to engage with. Steps are written here, under Show; value
// statements, stories and questions are picked from their own Playbooks pages.

interface ProductOption {
  id: string
  name: string
  demoStatus: ProductDemoStatus
  isActive: boolean
}

const ROLE_ICON: Record<StepRole, typeof Play> = { opening: Play, core: Layers, closing: Flag }
const ROLE_CLASS: Record<StepRole, string> = {
  opening: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  core: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300',
  closing: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
}
const WARN_PILL = `${PILL} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
const PART_LABEL = 'flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const ICON_BUTTON = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-600 transition-colors hover:bg-gray-100 hover:text-indigo-700 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-indigo-300'

interface Libraries { values: DemoValueStatement[]; stories: DemoStory[]; questions: DemoOpenQuestion[]; outcomes: DemoOutcome[] }
const NO_LIBRARIES: Libraries = { values: [], stories: [], questions: [], outcomes: [] }

export function DemoUseCasesConfig() {
  const { t } = useTranslation()
  const [products, setProducts] = useState<ProductOption[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [productId, setProductId] = useState('')
  const [useCases, setUseCases] = useState<DemoUseCase[] | null>(null)
  const [steps, setSteps] = useState<DemoStep[]>([])
  const [libraries, setLibraries] = useState<Libraries>(NO_LIBRARIES)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // Use cases the reader has folded, by id.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  // null = closed, 'new' = adding, otherwise the one being edited.
  const [editingUseCase, setEditingUseCase] = useState<'new' | DemoUseCase | null>(null)
  // A step being added to a use case (or to none), or edited.
  const [editingStep, setEditingStep] = useState<{ step: DemoStep | null; useCaseId: string | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<{ productId: string; count: number }[]>('/api/playbooks/demo-use-cases/summary'),
      api.get<{ productId: string; count: number }[]>('/api/playbooks/demo-steps/summary'),
      api.get<DemoValueStatement[]>('/api/playbooks/demo-value-statements'),
      api.get<DemoStory[]>('/api/playbooks/demo-stories'),
      api.get<DemoOpenQuestion[]>('/api/playbooks/demo-open-questions'),
      api.get<DemoOutcome[]>('/api/playbooks/demo-outcomes'),
    ]).then(([list, summary, stepSummary, values, stories, questions, outcomes]) => {
      if (cancelled) return
      if (!list.data) { setError(list.error); setProducts([]); return }
      if (!summary.data) setError(summary.error)
      const byId: Record<string, number> = {}
      for (const row of summary.data ?? []) byId[row.productId] = row.count
      const withSteps = new Set((stepSummary.data ?? []).map((r) => r.productId))
      const sorted = [...list.data].sort((a, b) => a.name.localeCompare(b.name))
      setProducts(sorted)
      setCounts(byId)
      setLibraries({ values: values.data ?? [], stories: stories.data ?? [], questions: questions.data ?? [], outcomes: outcomes.data ?? [] })
      // Open on a product that already has a demo, else the first one.
      setProductId((sorted.find((p) => (byId[p.id] ?? 0) > 0 || withSteps.has(p.id)) ?? sorted[0])?.id ?? ALL_PRODUCTS_ID)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!productId) { setUseCases(null); setSteps([]); return }
    let cancelled = false
    setUseCases(null)
    setFolded(new Set())
    const q = `productId=${encodeURIComponent(productId)}`
    void Promise.all([
      api.get<DemoUseCase[]>(`/api/playbooks/demo-use-cases?${q}`),
      api.get<DemoStep[]>(`/api/playbooks/demo-steps?${q}`),
    ]).then(([u, s]) => {
      // A slow answer for a product the reader has since switched away from is dropped.
      if (cancelled) return
      if (!u.data || !s.data) setError(u.error ?? s.error)
      setUseCases(u.data ?? [])
      setSteps(s.data ?? [])
    })
    return () => { cancelled = true }
  }, [productId])

  const product = products?.find((p) => p.id === productId) ?? null
  /** The list kept for All products (v1.585.0): told in every demo, and drawing only on content for every product. */
  const allProducts = productId === ALL_PRODUCTS_ID
  const listName = allProducts ? t('demos.all_products') : product?.name ?? ''
  // Totals and warnings count approved steps only: the others are not in any demo yet.
  const summary = useMemo(() => summarizeDemoSteps(steps.filter(isApproved)), [steps])

  // What this product's use cases can pick: approved, for this product or for every product.
  const pickable = useMemo((): UseCaseLibraries => {
    const mine = <T extends { id: string; approval?: ContentApproval; allProducts: boolean; productIds: string[] }>(items: T[]) => libraryItemsForProducts(items.filter(isApproved), productId && !allProducts ? [productId] : [])
    return {
      values: mine(libraries.values).map((v) => ({ id: v.id, label: v.statement, hint: t(`demos.value_kind.${v.kind}`) })),
      stories: mine(libraries.stories).map((x) => ({ id: x.id, label: x.title, ...(x.customerProfile ? { hint: x.customerProfile } : {}) })),
      questions: mine(libraries.questions).map((q) => ({ id: q.id, label: q.question, ...(q.groupLabel ? { hint: q.groupLabel } : {}) })),
      outcomes: libraries.outcomes.filter(isApproved).map((o) => ({ id: o.id, label: o.label })),
    }
  }, [libraries, productId, allProducts, t])

  function applyUseCases(next: DemoUseCase[]) {
    setUseCases(next)
    setCounts((c) => ({ ...c, [productId]: next.length }))
  }

  async function reloadSteps() {
    const res = await api.get<DemoStep[]>(`/api/playbooks/demo-steps?productId=${encodeURIComponent(productId)}`)
    if (res.data) setSteps(res.data)
    else setError(res.error)
  }

  async function removeUseCase(useCase: DemoUseCase) {
    if (!useCases || !window.confirm(t('admin.demo_use_cases.delete_confirm', { title: useCase.title }))) return
    setBusyId(useCase.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-use-cases/${useCase.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    applyUseCases(useCases.filter((u) => u.id !== useCase.id).map((u, i) => ({ ...u, position: i })))
  }

  async function moveUseCase(index: number, delta: -1 | 1) {
    if (!useCases) return
    // Only approved use cases are ordered by hand; the ones in User Created keep their place after them.
    const { approved, userCreated } = splitApproved(useCases)
    const target = index + delta
    if (target < 0 || target >= approved.length) return
    const next = [...approved]
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    setBusyId(moved.id)
    setError(null)
    const res = await api.post<DemoUseCase[]>('/api/playbooks/demo-use-cases/reorder', { productId, ids: [...next, ...userCreated].map((u) => u.id) })
    if (res.data) { applyUseCases(res.data); await reloadSteps() } else setError(res.error)
    setBusyId(null)
  }

  async function approveUseCase(useCase: DemoUseCase, approved: boolean) {
    if (!useCases) return
    setBusyId(useCase.id)
    setError(null)
    const result = await saveApproval('use_cases', useCase.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setUseCases(useCases.map((u) => (u.id === useCase.id ? { ...u, approval: result } : u)))
  }

  async function removeStep(step: DemoStep) {
    if (!window.confirm(t('admin.demo_steps.delete_confirm', { title: step.title }))) return
    setBusyId(step.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-steps/${step.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setSteps(steps.filter((s) => s.id !== step.id).map((s, i) => ({ ...s, position: i })))
  }

  // Swaps a step with its neighbor among its use case's approved steps; the product's other steps keep their order.
  async function moveStep(step: DemoStep, delta: -1 | 1) {
    const group = steps.filter((s) => s.useCaseId === step.useCaseId && isApproved(s))
    const other = group[group.findIndex((s) => s.id === step.id) + delta]
    if (!other) return
    const ids = steps.map((s) => (s.id === step.id ? other.id : s.id === other.id ? step.id : s.id))
    setBusyId(step.id)
    setError(null)
    const res = await api.post<DemoStep[]>('/api/playbooks/demo-steps/reorder', { productId, ids })
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setSteps(res.data)
  }

  async function approveStep(step: DemoStep, approved: boolean) {
    setBusyId(step.id)
    setError(null)
    const result = await saveApproval('steps', step.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setSteps(steps.map((s) => (s.id === step.id ? { ...s, approval: result } : s)))
  }

  const { approved, userCreated } = splitApproved(useCases ?? [])
  const known = new Set((useCases ?? []).map((u) => u.id))
  const looseSteps = steps.filter((s) => s.useCaseId === null || !known.has(s.useCaseId))
  const allFolded = (useCases ?? []).length > 0 && (useCases ?? []).every((u) => folded.has(u.id))
  const toggle = (id: string) => setFolded((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })

  // One step row. `index` is its place among its use case's approved steps; null for one not approved yet, which has no order.
  const stepRow = (step: DemoStep, index: number | null, count: number) => {
    const RoleIcon = ROLE_ICON[step.role]
    return (
      <li key={step.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 sm:flex-nowrap dark:border-gray-700 dark:bg-gray-900">
        {index !== null && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gray-100 text-xs font-semibold tabular-nums text-gray-700 dark:bg-gray-800 dark:text-gray-200">
            {index + 1}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {step.icon && (
              <DynamicIcon
                name={step.icon}
                className={`h-4 w-4 shrink-0 ${step.iconColor ? '' : 'text-indigo-600 dark:text-indigo-400'}`}
                style={step.iconColor ? { color: step.iconColor } : undefined}
              />
            )}
            <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{step.title}</span>
            <span className={`${PILL} ${ROLE_CLASS[step.role]}`}><RoleIcon className="h-3 w-3" />{t(`admin.demo_steps.role_${step.role}`)}</span>
            <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('admin.demo_steps.minutes', { count: step.durationMinutes })}</span>
            {step.optional && <span className={MUTED_PILL}><CircleDashed className="h-3 w-3" />{t('admin.demo_steps.optional')}</span>}
            <ApprovalPills item={step} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
            <span className="inline-flex items-center gap-1"><MessageSquareText className="h-3 w-3" />{t('admin.demo_steps.count_talk', { count: step.talkTrack.length })}</span>
            <span className="inline-flex items-center gap-1"><MousePointerClick className="h-3 w-3" />{t('admin.demo_steps.count_do', { count: step.doSteps.length })}</span>
            <span className="inline-flex items-center gap-1"><ListChecks className="h-3 w-3" />{t('admin.demo_steps.count_points', { count: step.keyPoints.length })}</span>
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {busyId === step.id && <Spinner className="h-3.5 w-3.5" />}
          <ApprovalButton item={step} disabled={busyId !== null} onChange={(next) => { void approveStep(step, next) }} />
          {index !== null && (
            <>
              <Button size="sm" variant="ghost" disabled={index === 0 || busyId !== null} onClick={() => { void moveStep(step, -1) }} title={t('admin.demo_steps.move_up')} aria-label={t('admin.demo_steps.move_up')}>
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="ghost" disabled={index === count - 1 || busyId !== null} onClick={() => { void moveStep(step, 1) }} title={t('admin.demo_steps.move_down')} aria-label={t('admin.demo_steps.move_down')}>
                <ArrowDown className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
          {canEdit(step) && (
            <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => setEditingStep({ step, useCaseId: step.useCaseId })} title={t('common.edit')} aria-label={t('common.edit')}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          )}
          {canDelete(step) && (
            <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => { void removeStep(step) }} title={t('common.delete')} aria-label={t('common.delete')}>
              <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
            </Button>
          )}
        </div>
      </li>
    )
  }

  // The steps of one use case (or of none): approved ones in order, then the ones waiting for approval.
  const stepList = (list: DemoStep[]) => {
    const split = splitApproved(list)
    return (
      <ol className="flex flex-col gap-2">
        {split.approved.map((step, index) => stepRow(step, index, split.approved.length))}
        {split.userCreated.map((step) => stepRow(step, null, 0))}
      </ol>
    )
  }

  const picked = <T extends { id: string }>(ids: readonly string[], list: readonly T[]): T[] => ids.flatMap((id) => list.filter((x) => x.id === id))

  // One use case. `index` is its place among the approved ones; null for one in User Created.
  const useCaseCard = (useCase: DemoUseCase, index: number | null) => {
    const mine = steps.filter((s) => s.useCaseId === useCase.id)
    const time = useCaseTime(useCase.id, mine.filter(isApproved))
    const open = !folded.has(useCase.id)
    const Chevron = open ? ChevronDown : ChevronRight
    const todo = emptyUseCaseSections(useCase, mine.length)
    const outcomes = [
      ...useCase.outcomeKeys.map((k) => t(`demos.outcome.${k}`)),
      ...picked(useCase.outcomeIds, libraries.outcomes).map((o) => o.label),
    ]
    const parts: { key: 'value' | 'story' | 'engage'; icon: ComponentType<{ className?: string }>; lines: { id: string; text: string; hint?: string }[] }[] = [
      { key: 'value', icon: Gem, lines: picked(useCase.valueIds, libraries.values).map((v) => ({ id: v.id, text: v.statement, hint: t(`demos.value_kind.${v.kind}`) })) },
      { key: 'story', icon: BookOpenText, lines: picked(useCase.storyIds, libraries.stories).map((x) => ({ id: x.id, text: x.title, ...(x.customerProfile ? { hint: x.customerProfile } : {}) })) },
      { key: 'engage', icon: MessagesSquare, lines: picked(useCase.questionIds, libraries.questions).map((q) => ({ id: q.id, text: q.question })) },
    ]
    const part = (key: 'value' | 'story' | 'engage') => {
      const p = parts.find((x) => x.key === key)!
      return (
        <div>
          <p className={PART_LABEL}><p.icon className="h-3.5 w-3.5" />{t(`demos.use_case.${key}`)}</p>
          {p.lines.length === 0 ? (
            <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">{t(`admin.demo_use_cases.${key}_empty`)}</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1">
              {p.lines.map((line) => (
                <li key={line.id} className="text-sm text-gray-800 dark:text-gray-200">
                  {line.text}
                  {line.hint && <span className="ml-2 text-[11px] text-gray-500 dark:text-gray-400">{line.hint}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )
    }
    return (
      <li key={useCase.id} className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        <div className="flex flex-wrap items-start gap-3 p-3 sm:flex-nowrap">
          <button type="button" onClick={() => toggle(useCase.id)} aria-expanded={open} className="flex min-w-0 flex-1 items-start gap-2 text-left">
            <Chevron className="mt-1 h-4 w-4 shrink-0 text-gray-400" />
            {index !== null && (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-xs font-semibold tabular-nums text-white dark:bg-indigo-500">
                {index + 1}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{useCase.title}</span>
                <span className={MUTED_PILL}><ListOrdered className="h-3 w-3" />{t('admin.demo_steps.summary_steps', { count: time.steps })}</span>
                <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('admin.demo_steps.minutes', { count: time.totalMinutes })}</span>
                <ApprovalPills item={useCase} />
                {todo.length > 0 && (
                  <span className={WARN_PILL}>
                    <CircleDashed className="h-3 w-3" />
                    {t('admin.demo_use_cases.todo', { list: todo.map((k) => t(`demos.use_case.${k}`)).join(', ') })}
                  </span>
                )}
              </span>
              {!open && useCase.goal && <span className="mt-1 line-clamp-1 block text-xs text-gray-500 dark:text-gray-400">{useCase.goal}</span>}
            </span>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {busyId === useCase.id && <Spinner className="h-3.5 w-3.5" />}
            <ApprovalButton item={useCase} disabled={busyId !== null} onChange={(next) => { void approveUseCase(useCase, next) }} />
            {index !== null && (
              <>
                <Button size="sm" variant="ghost" disabled={index === 0 || busyId !== null} onClick={() => { void moveUseCase(index, -1) }} title={t('admin.demo_steps.move_up')} aria-label={t('admin.demo_steps.move_up')}>
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="ghost" disabled={index === approved.length - 1 || busyId !== null} onClick={() => { void moveUseCase(index, 1) }} title={t('admin.demo_steps.move_down')} aria-label={t('admin.demo_steps.move_down')}>
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
            {canEdit(useCase) && (
              <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => setEditingUseCase(useCase)} title={t('common.edit')} aria-label={t('common.edit')}>
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            )}
            {canDelete(useCase) && (
              <Button
                size="sm" variant="ghost" disabled={busyId !== null || mine.length > 0} onClick={() => { void removeUseCase(useCase) }}
                title={mine.length > 0 ? t('admin.demo_use_cases.delete_has_steps') : t('common.delete')} aria-label={t('common.delete')}
              >
                <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
              </Button>
            )}
          </div>
        </div>
        {open && (
          <div className="flex flex-col gap-4 border-t border-gray-200 p-3 dark:border-gray-700">
            <div>
              <p className={PART_LABEL}><Goal className="h-3.5 w-3.5" />{t('demos.use_case.goal')}</p>
              {useCase.goal
                ? <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-200">{useCase.goal}</p>
                : <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">{t('admin.demo_use_cases.goal_empty')}</p>}
              {outcomes.length > 0 && (
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {outcomes.map((label) => <span key={label} className={MUTED_PILL}><Target className="h-3 w-3" />{label}</span>)}
                </p>
              )}
              {useCase.successSignal && (
                <p className="mt-1.5 text-sm text-gray-700 dark:text-gray-300">
                  <span className="font-medium">{t('demos.use_case.success')}</span> <span className="italic">{useCase.successSignal}</span>
                </p>
              )}
            </div>
            {part('value')}
            <div>
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <p className={PART_LABEL}><ListChecks className="h-3.5 w-3.5" />{t('demos.use_case.show')}</p>
                <div className="ml-auto">
                  <Button size="sm" variant="outline" disabled={steps.length >= DEMO_STEPS_PER_PRODUCT_MAX} onClick={() => setEditingStep({ step: null, useCaseId: useCase.id })}>
                    <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_steps.add')}
                  </Button>
                </div>
              </div>
              {mine.length === 0
                ? <p className="text-xs text-gray-400 dark:text-gray-500">{t('admin.demo_use_cases.show_empty')}</p>
                : stepList(mine)}
            </div>
            {part('story')}
            {part('engage')}
          </div>
        )}
      </li>
    )
  }

  const header = (
    <PlaybookIntro>{t('admin.demo_use_cases.description')}</PlaybookIntro>
  )

  if (!products) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

  const foldLabel = t(allFolded ? 'admin.demo_use_cases.expand_all' : 'admin.demo_use_cases.collapse_all')

  return (
    <section>
      {header}

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(error, { defaultValue: error })}</span>
        </div>
      )}

      {products.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <Package className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_steps.no_products')}</p>
          <Link to={PLAYBOOK_PRODUCTS_PATH} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
            <Package className="h-3.5 w-3.5" />{t('admin.demo_steps.open_products')}
          </Link>
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SingleSelect
              label={t('admin.demo_steps.product_label')}
              labelIcon={Package}
              value={productId}
              onChange={setProductId}
              options={[
                // The use cases told in every demo, listed first (v1.585.0).
                { value: ALL_PRODUCTS_ID, label: t('admin.demo_use_cases.product_option', { name: t('demos.all_products'), count: counts[ALL_PRODUCTS_ID] ?? 0 }) },
                ...products.map((p) => ({
                  value: p.id,
                  label: t('admin.demo_use_cases.product_option', { name: p.name, count: counts[p.id] ?? 0 }),
                })),
              ]}
            />
            {allProducts && (
              <span className={MUTED_PILL}>
                <Boxes className="h-3 w-3" />{t('admin.demo_use_cases.all_products_hint')}
              </span>
            )}
            {product && (
              <span className={MUTED_PILL}>
                <CircleDashed className="h-3 w-3" />
                {t('admin.demo_steps.product_status', { status: t(`admin.products.demo_status_${product.demoStatus}`) })}
              </span>
            )}
            <div className="ml-auto flex items-center gap-1">
              {(useCases ?? []).length > 1 && (
                <button
                  type="button" title={foldLabel} aria-label={foldLabel} className={ICON_BUTTON}
                  onClick={() => setFolded(allFolded ? new Set() : new Set((useCases ?? []).map((u) => u.id)))}
                >
                  {allFolded ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
                </button>
              )}
              <Button size="sm" onClick={() => setEditingUseCase('new')} disabled={!useCases || useCases.length >= USE_CASES_PER_PRODUCT_MAX}>
                <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_use_cases.add')}
              </Button>
            </div>
          </div>

          {!useCases ? (
            <div className="flex justify-center p-6"><Spinner /></div>
          ) : useCases.length === 0 && steps.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
              <Goal className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
              <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_use_cases.empty', { name: listName })}</p>
              <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_use_cases.empty_hint')}</p>
            </div>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                <span className={MUTED_PILL}><Goal className="h-3 w-3" />{t('admin.demo_use_cases.summary', { count: approved.length })}</span>
                <span className={MUTED_PILL}><ListOrdered className="h-3 w-3" />{t('admin.demo_steps.summary_steps', { count: summary.count })}</span>
                <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('admin.demo_steps.summary_total', { minutes: summary.totalMinutes })}</span>
                <span className={MUTED_PILL}><ListChecks className="h-3 w-3" />{t('admin.demo_steps.summary_required', { minutes: summary.requiredMinutes })}</span>
              </div>
              {/* A demo opens and closes with a product's own steps unless the All products list has them, so that list is not warned. */}
              {!allProducts && summary.count > 0 && (summary.openings !== 1 || summary.closings !== 1) && (
                <div className="mb-2 flex flex-col gap-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  {summary.openings === 0 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_no_opening')}</span>}
                  {summary.openings > 1 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_many_openings')}</span>}
                  {summary.closings === 0 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_no_closing')}</span>}
                  {summary.closings > 1 && <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_steps.warn_many_closings')}</span>}
                </div>
              )}
              {(approved.length > 0 || userCreated.length > 0) && (
                <PlaybookListCard section="demo_steps" count={approved.length} approvedOnly={userCreated.length > 0}>
                  <ol className="flex flex-col gap-3">
                    {approved.map((useCase, index) => useCaseCard(useCase, index))}
                  </ol>
                </PlaybookListCard>
              )}
              {looseSteps.length > 0 && (
                <div className="mt-4 rounded-lg border border-dashed border-gray-300 bg-white p-3 dark:border-gray-600 dark:bg-gray-800">
                  <CardBar pad="sm" className="justify-start gap-2">
                    <ListOrdered className={cn('h-4 w-4', THEME_ICON_CLASS)} />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_use_cases.loose_title')}</h3>
                  </CardBar>
                  <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_use_cases.loose_hint')}</p>
                  {stepList(looseSteps)}
                </div>
              )}
              <UserCreatedGroup key={productId} count={userCreated.length}>
                <ul className="flex flex-col gap-3">
                  {userCreated.map((useCase) => useCaseCard(useCase, null))}
                </ul>
              </UserCreatedGroup>
            </>
          )}
        </>
      )}

      <DemoUseCaseDialog
        open={editingUseCase !== null}
        useCase={editingUseCase === 'new' ? null : editingUseCase}
        productId={productId}
        productName={listName}
        libraries={pickable}
        onClose={() => setEditingUseCase(null)}
        onSaved={(saved, isNew) => {
          applyUseCases(isNew ? [...(useCases ?? []), saved] : (useCases ?? []).map((u) => (u.id === saved.id ? saved : u)))
          setEditingUseCase(null)
        }}
      />
      <DemoStepDialog
        open={editingStep !== null}
        step={editingStep?.step ?? null}
        productId={productId}
        productName={listName}
        useCaseRequired={allProducts}
        useCases={useCases ?? []}
        defaultUseCaseId={editingStep?.useCaseId ?? null}
        onClose={() => setEditingStep(null)}
        onSaved={() => {
          setEditingStep(null)
          // A new or moved step changes other steps' places, so the list is read again.
          void reloadSteps()
        }}
      />
    </section>
  )
}
