import { Fragment, useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, BookOpenText, CheckCircle2, ChevronDown, ChevronRight, Flag, Goal, GripVertical, Info, ListChecks, ListOrdered, MessageCircleQuestion, Play, Plus, Sparkles, Target, Trash2, TrendingUp, X } from 'lucide-react'
import type { PlanStepInput } from '../../../../shared/demoPlan.js'
import {
  DEMO_SCRIPT_MAX, isRecommendedUseCase, scriptItemTime, scriptMoved, scriptWith, scriptWithStep, scriptWithout,
  type DemoScriptItem, type DemoScriptUseCase, type ScriptRecommendFor,
} from '../../../../shared/demoScript.js'
import { Button } from '../../ui/button.js'
import { cn } from '../../../lib/utils.js'
import { INFO_PILL, MUTED_PILL, OK_PILL } from '../demoUi.js'
import { VALUE_KIND_PILL } from '../DemoRunTools.js'
import { PRODUCT_SWATCHES, SHARED_SWATCH } from './PlanTimeline.js'
import { HINT, THEME_BORDER, THEME_SOFT, THEME_TEXT } from './planUi.js'

// Plan a Demo → Deliver The Demo → Script (v1.570.0): the script builder.
// Left, the approved use cases of the products picked; right, the ones this
// demo shows, in order, between the demo's own opening and closing steps. A
// use case goes across by dragging or by its Add button, and is reordered by
// dragging or by its arrows, so the builder works without a mouse. The (i) on
// a card opens what the use case covers in a drawer on the side; there the
// steps of a use case in the script can be unticked to leave them out. The
// script starts empty, and an empty script changes nothing: the demo then runs
// every approved use case. "Recommended" is read from the links kept in
// Playbooks (isRecommendedUseCase); nothing here calls AI. (v1.574.0) The
// left cards start folded to save height: the title (two lines at most) and a
// row with time, steps, (i) and an icon-only Add. Clicking the title unfolds
// the goal; which cards are open is kept in this component only.

const DRAG_TYPE = 'application/x-impactiq-use-case'
const ICON_BTN = 'flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-transparent dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100'
const PANE = 'flex min-w-0 flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50/70 p-2 dark:border-gray-700 dark:bg-gray-900/40'
const TILE = 'rounded-md border bg-white px-2 py-1.5 dark:bg-gray-800'
const PANE_TITLE = 'flex items-center gap-1.5 px-1 text-xs font-semibold text-gray-700 dark:text-gray-200'

export interface PlanScriptClock {
  reserveMinutes: number
  plannedMinutes: number
  /** Minutes of the meeting open to steps; null with no meeting length. */
  budgetMinutes: number | null
}

export function PlanScript({ useCases, steps, script, onChange, productIds, productNames, recommend, opening, closing, clock }: {
  /** The approved use cases of the products picked, in product then Playbooks order. */
  useCases: readonly DemoScriptUseCase[]
  /** Every approved step of the products picked. */
  steps: readonly PlanStepInput[]
  script: readonly DemoScriptItem[]
  onChange: (next: DemoScriptItem[]) => void
  productIds: readonly string[]
  productNames: ReadonlyMap<string, string>
  recommend: ScriptRecommendFor
  /** The demo's own opening and closing steps, whatever the script holds. */
  opening: PlanStepInput | null
  closing: PlanStepInput | null
  clock: PlanScriptClock
}) {
  const { t } = useTranslation()
  const [detailsId, setDetailsId] = useState<string | null>(null)
  /** Available cards unfolded to show their goal; all folded at first. */
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set())
  const toggleOpen = (id: string) => setOpenIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const [dragging, setDragging] = useState<string | null>(null)
  /** The place in the script a dragged card would land: an index, or null when it is not over the script. */
  const [dropAt, setDropAt] = useState<number | null>(null)

  // Only a use case with steps to show can go in a script.
  const offered = useCases.filter((u) => scriptItemTime(u.id, steps).steps > 0)
  const byId = new Map(offered.map((u) => [u.id, u]))
  const items = script.flatMap((i) => { const useCase = byId.get(i.useCaseId); return useCase ? [{ item: i, useCase }] : [] })
  const inScript = new Set(items.map((x) => x.useCase.id))
  const full = items.length >= DEMO_SCRIPT_MAX
  const recommended = offered.filter((u) => isRecommendedUseCase(u, recommend))
  const toAdd = recommended.filter((u) => !inScript.has(u.id))
  const swatch = (productId: string | null) => productId === null ? SHARED_SWATCH : PRODUCT_SWATCHES[Math.max(0, productIds.indexOf(productId)) % PRODUCT_SWATCHES.length]!
  const details = detailsId ? byId.get(detailsId) ?? null : null

  const dragStart = (e: DragEvent, id: string) => {
    e.dataTransfer.setData(DRAG_TYPE, id)
    e.dataTransfer.setData('text/plain', byId.get(id)?.title ?? '')
    e.dataTransfer.effectAllowed = 'move'
    setDragging(id)
  }
  const dragEnd = () => { setDragging(null); setDropAt(null) }
  const over = (e: DragEvent, index: number) => {
    if (!dragging) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    if (dropAt !== index) setDropAt(index)
  }
  const drop = (e: DragEvent, index: number) => {
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragging
    e.preventDefault()
    e.stopPropagation()
    dragEnd()
    if (id && byId.has(id)) onChange(scriptWith(script, id, index))
  }
  // Dropped back on the left: out of the script.
  const dropOut = (e: DragEvent) => {
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragging
    e.preventDefault()
    dragEnd()
    if (id && inScript.has(id)) onChange(scriptWithout(script, id))
  }

  if (productIds.length === 0) return <p className={HINT}>{t('demos.script.no_products')}</p>
  if (offered.length === 0) return <p className={HINT}>{t('demos.script.available_none')}</p>

  const left = clock.budgetMinutes === null ? null : clock.budgetMinutes - clock.plannedMinutes
  const nameOf = (productId: string | null) => (productId === null ? t('demos.all_products') : productNames.get(productId) ?? '')
  // The use cases kept for All products come first (v1.585.0), then each product's.
  const groups = [null, ...productIds].filter((id) => offered.some((u) => u.productId === id))
  const dropLine = (index: number) => dropAt === index && <li aria-hidden="true" className="h-0.5 rounded-full bg-[var(--color-primary-light,#2563eb)] dark:bg-[var(--color-primary-dark,#3b82f6)]" />

  return (
    <div className="flex flex-col gap-2">
      <p className={HINT}>{t('demos.script.intro')}</p>
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
        {/* Available */}
        <section className={PANE} aria-label={t('demos.script.available_title')} onDragOver={(e) => { if (dragging && inScript.has(dragging)) { e.preventDefault(); setDropAt(null) } }} onDrop={dropOut}>
          <h3 className={PANE_TITLE}><BookOpenText className={cn('h-3.5 w-3.5', THEME_TEXT)} />{t('demos.script.available_title')}<span className="font-normal text-gray-500 dark:text-gray-400">{offered.length}</span></h3>
          {groups.map((productId) => {
            const mine = offered.filter((u) => u.productId === productId)
            return (
              <div key={productId ?? 'all'} className="flex flex-col gap-1.5">
                {groups.length > 1 && (
                  <p className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    <span className={cn('h-2 w-2 rounded-sm', swatch(productId))} />{nameOf(productId)}
                  </p>
                )}
                <ul className="flex flex-col gap-1.5">
                  {mine.map((u) => {
                    const time = scriptItemTime(u.id, steps)
                    const picked = inScript.has(u.id)
                    const hasGoal = u.goal.trim() !== ''
                    const isOpen = hasGoal && openIds.has(u.id)
                    const toggleLabel = t(isOpen ? 'demos.script.hide_goal' : 'demos.script.show_goal', { title: u.title })
                    return (
                      <li
                        key={u.id} draggable={!picked && !full} onDragStart={(e) => dragStart(e, u.id)} onDragEnd={dragEnd}
                        className={cn(TILE, 'flex flex-col gap-1', picked ? 'border-dashed border-gray-300 dark:border-gray-600' : 'cursor-grab border-gray-200 active:cursor-grabbing dark:border-gray-700', dragging === u.id && 'opacity-40')}
                      >
                        <div className={cn('flex items-start gap-1.5 text-[13px] font-medium leading-snug text-gray-900 dark:text-gray-100', picked && 'text-gray-500 dark:text-gray-400')}>
                          <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-300 dark:text-gray-600" aria-hidden="true" />
                          {hasGoal ? (
                            <button
                              type="button" onClick={() => toggleOpen(u.id)} aria-expanded={isOpen} title={toggleLabel} aria-label={toggleLabel}
                              className="flex min-w-0 flex-1 items-start gap-1 text-left hover:text-[var(--color-primary-light,#2563eb)] dark:hover:text-[var(--color-primary-dark,#3b82f6)]"
                            >
                              <span className="min-w-0 flex-1 break-words line-clamp-2">{u.title}</span>
                              {isOpen
                                ? <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
                                : <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />}
                            </button>
                          ) : <span className="min-w-0 flex-1 break-words line-clamp-2" title={u.title}>{u.title}</span>}
                        </div>
                        {hasGoal && isOpen && <p className="pl-5 text-xs text-gray-600 dark:text-gray-300">{t('demos.use_case.goal_line', { goal: u.goal })}</p>}
                        <div className="flex items-center gap-1.5 pl-5">
                          <span className={cn(HINT, 'mr-auto min-w-0 truncate')}>{t('demos.script.tile_time', { minutes: time.minutes, steps: time.steps })}</span>
                          {isRecommendedUseCase(u, recommend) && (
                            <span className={cn(INFO_PILL, 'shrink-0 px-1')} title={t('demos.script.recommended_hint')} role="img" aria-label={t('demos.script.recommended')}><Sparkles className="h-3 w-3" aria-hidden="true" /></span>
                          )}
                          <button type="button" className={ICON_BTN} onClick={() => setDetailsId(u.id)} title={t('demos.script.details_title', { title: u.title })} aria-label={t('demos.script.details_title', { title: u.title })}><Info className="h-3.5 w-3.5" /></button>
                          {picked
                            ? <span className={cn(OK_PILL, 'shrink-0 px-1')} title={t('demos.script.in_script')} role="img" aria-label={t('demos.script.in_script')}><CheckCircle2 className="h-3 w-3" aria-hidden="true" /></span>
                            : (
                              <Button type="button" size="sm" variant="outline" className="h-6 w-6 shrink-0 p-0" disabled={full} onClick={() => onChange(scriptWith(script, u.id))} title={t('demos.script.add_title', { title: u.title })} aria-label={t('demos.script.add_title', { title: u.title })}>
                                <Plus className="h-3.5 w-3.5" />
                              </Button>
                            )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </section>

        {/* Your script */}
        <section className={cn(PANE, dragging && dropAt !== null && THEME_BORDER)} aria-label={t('demos.script.script_title')} onDragOver={(e) => over(e, items.length)} onDrop={(e) => drop(e, items.length)}>
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h3 className={PANE_TITLE}><ListOrdered className={cn('h-3.5 w-3.5', THEME_TEXT)} />{t('demos.script.script_title')}<span className="font-normal text-gray-500 dark:text-gray-400">{items.length}</span></h3>
            <span className="flex items-center gap-1.5">
              <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={toAdd.length === 0 || full} onClick={() => onChange(toAdd.reduce<DemoScriptItem[]>((list, u) => scriptWith(list, u.id), [...script]))} title={recommended.length === 0 ? t('demos.script.add_recommended_none') : t('demos.script.recommended_hint')}>
                <Sparkles className="h-3 w-3" />{t('demos.script.add_recommended', { count: toAdd.length })}
              </Button>
              {items.length > 0 && (
                <button type="button" className={ICON_BTN} onClick={() => onChange([])} title={t('demos.script.clear')} aria-label={t('demos.script.clear')}><Trash2 className="h-3.5 w-3.5" /></button>
              )}
            </span>
          </div>
          <ol className="flex flex-col gap-1.5">
            {opening && (
              <li className={cn(TILE, 'flex items-center gap-2 border-dashed border-gray-300 text-xs text-gray-600 dark:border-gray-600 dark:text-gray-300')}>
                <Play className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
                <span className="font-semibold">{t('demos.script.opening')}</span>
                <span className="min-w-0 flex-1 truncate">{opening.title}</span>
                <span>{t('demos.minutes', { count: opening.durationMinutes })}</span>
              </li>
            )}
            {items.length === 0 && (
              <li className={cn('flex flex-col items-center gap-1 rounded-md border-2 border-dashed px-3 py-5 text-center', dragging ? THEME_BORDER : 'border-gray-300 dark:border-gray-600')}>
                <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('demos.script.empty_title')}</p>
                <p className={HINT}>{t('demos.script.empty_body')}</p>
                <p className={HINT}>{t('demos.script.empty_runs_all')}</p>
              </li>
            )}
            {items.map(({ item, useCase }, index) => {
              const time = scriptItemTime(useCase.id, steps, item.skipStepIds)
              return (
                <Fragment key={useCase.id}>
                  {dropLine(index)}
                  <li
                    draggable onDragStart={(e) => dragStart(e, useCase.id)} onDragEnd={dragEnd} onDragOver={(e) => over(e, index)} onDrop={(e) => drop(e, index)}
                    className={cn(TILE, 'flex cursor-grab flex-col gap-1 border-gray-200 active:cursor-grabbing dark:border-gray-700', dragging === useCase.id && 'opacity-40')}
                  >
                    <p className="flex items-start gap-1.5 text-[13px] font-medium leading-snug text-gray-900 dark:text-gray-100">
                      <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-300 dark:text-gray-600" aria-hidden="true" />
                      <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', THEME_SOFT, THEME_TEXT)}>{index + 1}</span>
                      <span className="min-w-0 flex-1 break-words">{useCase.title}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-5">
                      <span className={cn(HINT, 'mr-auto flex flex-wrap items-center gap-x-1.5')}>
                        {groups.length > 1 && <span className="flex items-center gap-1"><span className={cn('h-2 w-2 rounded-sm', swatch(useCase.productId))} />{nameOf(useCase.productId)}</span>}
                        <span>{t('demos.script.item_time', { kept: time.kept, total: time.steps, minutes: time.minutes })}</span>
                      </span>
                      <span className="flex items-center">
                        <button type="button" className={ICON_BTN} onClick={() => setDetailsId(useCase.id)} title={t('demos.script.details_title', { title: useCase.title })} aria-label={t('demos.script.details_title', { title: useCase.title })}><Info className="h-3.5 w-3.5" /></button>
                        <button type="button" className={ICON_BTN} disabled={index === 0} onClick={() => onChange(scriptMoved(script, useCase.id, -1))} title={t('demos.script.move_up')} aria-label={t('demos.script.move_up')}><ArrowUp className="h-3.5 w-3.5" /></button>
                        <button type="button" className={ICON_BTN} disabled={index === items.length - 1} onClick={() => onChange(scriptMoved(script, useCase.id, 1))} title={t('demos.script.move_down')} aria-label={t('demos.script.move_down')}><ArrowDown className="h-3.5 w-3.5" /></button>
                        <button type="button" className={ICON_BTN} onClick={() => onChange(scriptWithout(script, useCase.id))} title={t('demos.script.remove_title', { title: useCase.title })} aria-label={t('demos.script.remove_title', { title: useCase.title })}><X className="h-3.5 w-3.5" /></button>
                      </span>
                    </div>
                  </li>
                </Fragment>
              )
            })}
            {items.length > 0 && dropLine(items.length)}
            {closing && (
              <li className={cn(TILE, 'flex items-center gap-2 border-dashed border-gray-300 text-xs text-gray-600 dark:border-gray-600 dark:text-gray-300')}>
                <Flag className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
                <span className="font-semibold">{t('demos.script.closing')}</span>
                <span className="min-w-0 flex-1 truncate">{closing.title}</span>
                <span>{t('demos.minutes', { count: closing.durationMinutes })}</span>
              </li>
            )}
          </ol>
          <p className="flex flex-wrap items-center gap-1.5 px-1 text-xs text-gray-600 dark:text-gray-300">
            <span>{clock.budgetMinutes === null
              ? t('demos.script.clock_open', { planned: clock.plannedMinutes })
              : t('demos.script.clock', { reserve: clock.reserveMinutes, planned: clock.plannedMinutes, budget: clock.budgetMinutes })}</span>
            {left !== null && left >= 0 && <span className={MUTED_PILL}>{t('demos.script.free', { count: left })}</span>}
            {left !== null && left < 0 && <span className={cn(MUTED_PILL, 'border-red-200 bg-red-50 font-semibold text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300')}>{t('demos.script.over', { count: -left })}</span>}
          </p>
        </section>
      </div>
      {details && (
        <UseCaseDrawer
          useCase={details}
          productName={nameOf(details.productId)}
          steps={steps.filter((s) => s.useCaseId === details.id && s.role === 'core').sort((a, b) => a.position - b.position)}
          item={script.find((i) => i.useCaseId === details.id) ?? null}
          canAdd={!full}
          onAdd={() => onChange(scriptWith(script, details.id))}
          onRemove={() => onChange(scriptWithout(script, details.id))}
          onStep={(stepId, shown) => onChange(scriptWithStep(script, details.id, stepId, shown))}
          onClose={() => setDetailsId(null)}
        />
      )}
    </div>
  )
}

function DrawerSection({ icon: Icon, title, children }: { icon: typeof Info; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"><Icon className={cn('h-3.5 w-3.5', THEME_TEXT)} />{title}</h4>
      {children}
    </section>
  )
}

/** What one use case covers, in a drawer on the side of the page. */
function UseCaseDrawer({ useCase, productName, steps, item, canAdd, onAdd, onRemove, onStep, onClose }: {
  useCase: DemoScriptUseCase
  productName: string
  /** The use case's main steps, in order. */
  steps: readonly PlanStepInput[]
  /** Its place in the script; null while it is not in it. */
  item: DemoScriptItem | null
  canAdd: boolean
  onAdd: () => void
  onRemove: () => void
  onStep: (stepId: string, shown: boolean) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const time = scriptItemTime(useCase.id, steps, item?.skipStepIds ?? [])
  const serves = [...useCase.outcomeKeys.map((k) => t(`demos.outcome.${k}`)), ...useCase.outcomes.map((o) => o.label)]
  const BODY = 'text-sm text-gray-800 dark:text-gray-200'
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end print:hidden">
      <button type="button" className="absolute inset-0 cursor-default bg-gray-900/30 dark:bg-black/50" onClick={onClose} aria-label={t('common.close')} tabIndex={-1} />
      <aside role="dialog" aria-modal="true" aria-label={useCase.title} className="relative flex h-full w-full max-w-md flex-col border-l border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800">
        <header className="flex items-start gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-700">
          <Goal className={cn('mt-0.5 h-4 w-4 shrink-0', THEME_TEXT)} aria-label={t('demos.use_case.label')} />
          <div className="min-w-0 flex-1">
            <h3 className="break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{useCase.title}</h3>
            <p className={HINT}>{[productName, t('demos.script.item_time', { kept: time.kept, total: time.steps, minutes: time.minutes })].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className={ICON_BTN} onClick={onClose} title={t('common.close')} aria-label={t('common.close')}><X className="h-4 w-4" /></button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
          <DrawerSection icon={Target} title={t('demos.use_case.goal')}>
            <p className={BODY}>{useCase.goal.trim() || t('demos.script.drawer_nothing')}</p>
          </DrawerSection>
          {useCase.successSignal.trim() && (
            <DrawerSection icon={CheckCircle2} title={t('demos.use_case.success')}>
              <p className={BODY}>{useCase.successSignal}</p>
            </DrawerSection>
          )}
          {serves.length > 0 && (
            <DrawerSection icon={TrendingUp} title={t('demos.script.drawer_serves')}>
              <p className="flex flex-wrap gap-1">{serves.map((label) => <span key={label} className={MUTED_PILL}>{label}</span>)}</p>
            </DrawerSection>
          )}
          <DrawerSection icon={Sparkles} title={t('demos.use_case.value')}>
            {useCase.values.length === 0 ? <p className={HINT}>{t('demos.script.drawer_nothing')}</p> : (
              <ul className="flex flex-col gap-1.5">
                {useCase.values.map((v) => (
                  <li key={v.id} className={cn(BODY, 'flex items-start gap-2')}>
                    <span className={cn('mt-0.5 shrink-0 rounded px-1.5 text-[11px] font-semibold', VALUE_KIND_PILL[v.kind])}>{t(`demos.value_kind.${v.kind}`)}</span>
                    <span className="min-w-0">{v.statement}</span>
                  </li>
                ))}
              </ul>
            )}
          </DrawerSection>
          <DrawerSection icon={ListChecks} title={item ? t('demos.script.drawer_steps_untick') : t('demos.use_case.show')}>
            <ul className="flex flex-col gap-1">
              {steps.map((s) => {
                const shown = !item?.skipStepIds.includes(s.id)
                return (
                  <li key={s.id}>
                    <label className={cn(BODY, 'flex items-center gap-2', item && 'cursor-pointer', !shown && 'text-gray-400 line-through dark:text-gray-500')}>
                      {item && <input type="checkbox" className="h-3.5 w-3.5 rounded border-gray-300 dark:border-gray-600" checked={shown} onChange={(e) => onStep(s.id, e.target.checked)} />}
                      <span className="min-w-0 flex-1">{s.title}</span>
                      {s.optional && <span className={MUTED_PILL}>{t('demos.script.step_optional')}</span>}
                      <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{t('demos.minutes', { count: s.durationMinutes })}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </DrawerSection>
          <DrawerSection icon={BookOpenText} title={t('demos.use_case.story')}>
            {useCase.stories.length === 0 ? <p className={HINT}>{t('demos.script.drawer_nothing')}</p> : (
              <ul className="flex flex-col gap-2">
                {useCase.stories.map((s) => (
                  <li key={s.id} className={BODY}>
                    <p className="font-medium">{s.title}</p>
                    <p className="text-xs text-gray-600 dark:text-gray-300">{[s.customerProfile, s.situation, s.approach, s.result].map((x) => x.trim()).filter(Boolean).join(' · ')}</p>
                  </li>
                ))}
              </ul>
            )}
          </DrawerSection>
          <DrawerSection icon={MessageCircleQuestion} title={t('demos.use_case.engage')}>
            {useCase.questions.length === 0 ? <p className={HINT}>{t('demos.script.drawer_nothing')}</p> : (
              <ul className="flex list-disc flex-col gap-1 pl-5">
                {useCase.questions.map((q) => <li key={q.id} className={BODY}>{q.question}</li>)}
              </ul>
            )}
          </DrawerSection>
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-gray-200 px-4 py-3 dark:border-gray-700">
          {item
            ? <Button type="button" size="sm" variant="outline" onClick={onRemove}><X className="h-3.5 w-3.5" />{t('demos.script.remove_from_script')}</Button>
            : <Button type="button" size="sm" disabled={!canAdd} onClick={onAdd}><Plus className="h-3.5 w-3.5" />{t('demos.script.add_to_script')}</Button>}
        </footer>
      </aside>
    </div>,
    document.body,
  )
}
