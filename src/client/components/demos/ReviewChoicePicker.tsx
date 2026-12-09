import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, PenLine, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Input } from '../ui/input.js'
import { cn } from '../../lib/utils.js'
import { ReviewChoiceGlyph } from './ReviewChoiceGlyph.js'
import { REVIEW_CHOICE_LABEL_MAX, reviewChoiceText, type DemoReviewChoice, type ReviewChoiceKind } from '../../../shared/demoReviewChoices.js'
import { DEMO_REVIEW_CHIPS_MAX, reviewPickText, type DemoReviewPick } from '../../../shared/demoReview.js'

// Picking an After The Demo item on a demo's Review tab and Follow-ups card (v1.582.0).
// - ReviewChoiceChips: one-line chips that wrap (Technical Assessment and Sentiment) while a
//   list has at most DEMO_REVIEW_CHIPS_MAX items, then a dropdown; "Your own" writes one in.
// - ReviewChoiceDropdown: a dropdown with each item's icon, and a write-in at the bottom.
// The value is what the review route takes: an item's id, a name written in, or nothing.

export type ReviewPickValue = { choiceId: string } | { writeIn: string } | null

/** The items a demo's Review tab offers, read once per demo (owner only). */
export function useReviewChoices(demoId: string, enabled: boolean): { items: DemoReviewChoice[]; loading: boolean; reload: () => void } {
  const [items, setItems] = useState<DemoReviewChoice[]>([])
  const [loading, setLoading] = useState(enabled)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!enabled) { setLoading(false); return undefined }
    let live = true
    setLoading(true)
    void api.get<DemoReviewChoice[]>(`/api/demos/${demoId}/review/choices`).then((res) => {
      if (!live) return
      setItems(res.data ?? [])
      setLoading(false)
    })
    return () => { live = false }
  }, [demoId, enabled, tick])
  return { items, loading, reload: () => setTick((n) => n + 1) }
}

/** The kind's items, plus the demo's current pick when its item is gone or no longer offered. */
function optionsFor(items: readonly DemoReviewChoice[], kind: ReviewChoiceKind, current: DemoReviewPick | null): { id: string; icon: string | null; iconColor: string | null; text: (t: (k: string) => string) => string }[] {
  const list = items.filter((i) => i.kind === kind).map((i) => ({ id: i.id, icon: i.icon, iconColor: i.iconColor, text: (t: (k: string) => string) => reviewChoiceText(i, t) }))
  if (current?.choiceId && !list.some((o) => o.id === current.choiceId)) {
    list.push({ id: current.choiceId, icon: current.icon, iconColor: current.iconColor, text: (t) => reviewPickText(current, t) })
  }
  return list
}

const selectedId = (v: ReviewPickValue): string | null => (v && 'choiceId' in v ? v.choiceId : null)
const writtenIn = (v: ReviewPickValue): string | null => (v && 'writeIn' in v ? v.writeIn : null)

const CHIP = 'inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium leading-none transition-colors'
const CHIP_OFF = 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800'
const CHIP_ON = 'border-[var(--color-primary-light,#4f46e5)] bg-[color-mix(in_srgb,var(--color-primary-light,#4f46e5)_10%,white)] text-gray-900 ring-1 ring-[var(--color-primary-light,#4f46e5)] dark:border-[var(--color-primary-dark,#818cf8)] dark:bg-[color-mix(in_srgb,var(--color-primary-dark,#818cf8)_20%,transparent)] dark:text-gray-50 dark:ring-[var(--color-primary-dark,#818cf8)]'

function WriteIn({ value, onChange, onCancel, label, autoFocus = true }: { value: string; onChange: (v: string) => void; onCancel?: () => void; label: string; autoFocus?: boolean }) {
  const { t } = useTranslation()
  // A name is meant to be 1 to 3 words; the counter says so and never blocks a save.
  const words = value.trim() ? value.trim().split(/\s+/).length : 0
  return (
    <div className="flex items-center gap-1">
      <Input
        className="h-8 min-w-0 flex-1 text-sm" value={value} maxLength={REVIEW_CHOICE_LABEL_MAX} autoFocus={autoFocus}
        placeholder={t('demos.review.write_in_placeholder')} aria-label={label} onChange={(e) => onChange(e.target.value)}
      />
      <span aria-live="polite" className={cn('shrink-0 text-xs tabular-nums', words > 3 ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-gray-400 dark:text-gray-500')}>
        {t('demos.review.write_in_words', { count: words })}
      </span>
      {onCancel && (
        <button type="button" onClick={onCancel} className="rounded p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label={t('demos.review.write_in_cancel')} title={t('demos.review.write_in_cancel')}>
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

/** Chips while the list is short, a dropdown past that; "Your own" writes a name in. */
export function ReviewChoiceChips({ items, kind, current, value, onChange, label, invalid }: {
  items: readonly DemoReviewChoice[]
  kind: ReviewChoiceKind
  current: DemoReviewPick | null
  value: ReviewPickValue
  onChange: (v: ReviewPickValue) => void
  label: string
  invalid?: boolean
}) {
  const { t } = useTranslation()
  const options = optionsFor(items, kind, current)
  if (options.length > DEMO_REVIEW_CHIPS_MAX) {
    return <ReviewChoiceDropdown items={items} kind={kind} current={current} value={value} onChange={onChange} label={label} invalid={invalid} />
  }
  const typing = writtenIn(value)
  return (
    <div className="flex flex-col gap-2">
      <div role="radiogroup" aria-label={label} className={cn('flex flex-wrap gap-1.5', invalid && 'rounded-md ring-1 ring-rose-400 ring-offset-2 dark:ring-offset-gray-800')}>
        {options.map((o) => {
          const on = selectedId(value) === o.id
          return (
            <button key={o.id} type="button" role="radio" aria-checked={on} className={cn(CHIP, on ? CHIP_ON : CHIP_OFF)} onClick={() => onChange(on ? null : { choiceId: o.id })}>
              <ReviewChoiceGlyph item={o} className="h-3.5 w-3.5" />
              <span className="truncate">{o.text(t)}</span>
            </button>
          )
        })}
        <button type="button" role="radio" aria-checked={typing !== null} className={cn(CHIP, typing !== null ? CHIP_ON : CHIP_OFF)} onClick={() => onChange(typing !== null ? null : { writeIn: '' })}>
          <PenLine className="h-3.5 w-3.5 text-gray-400" />{t('demos.review.your_own')}
        </button>
      </div>
      {typing !== null && <WriteIn value={typing} label={label} onChange={(v) => onChange({ writeIn: v })} onCancel={() => onChange(null)} />}
    </div>
  )
}

/**
 * A popover opened from a button and drawn in a portal under it, so no parent's overflow clips
 * it; it closes on an outside click, an outside scroll or Escape.
 */
export function useAnchoredPopover(minWidth = 220) {
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return
    const b = btnRef.current.getBoundingClientRect()
    const width = Math.max(b.width, minWidth)
    setRect({ top: b.bottom + 4, left: Math.max(8, Math.min(b.left, window.innerWidth - width - 8)), width })
  }, [open, minWidth])
  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return
      setOpen(false)
    }
    const onScroll = (e: Event) => { if (!popRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    window.addEventListener('scroll', onScroll, true)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); window.removeEventListener('scroll', onScroll, true); document.removeEventListener('keydown', onKey) }
  }, [open])
  return { open, setOpen, rect, btnRef, popRef }
}

export const POPOVER = 'fixed z-[1000] max-h-72 overflow-y-auto rounded-md border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800'
export const POPOVER_ROW = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-700'

/** A dropdown of the kind's items with their icons, a "none" row and a write-in at the bottom. */
export function ReviewChoiceDropdown({ items, kind, current, value, onChange, label, invalid, placeholder, id }: {
  items: readonly DemoReviewChoice[]
  kind: ReviewChoiceKind
  current: DemoReviewPick | null
  value: ReviewPickValue
  onChange: (v: ReviewPickValue) => void
  label: string
  invalid?: boolean
  placeholder?: string
  id?: string
}) {
  const { t } = useTranslation()
  const options = optionsFor(items, kind, current)
  const { open, setOpen, rect, btnRef, popRef } = useAnchoredPopover()
  const typing = writtenIn(value)
  const picked = options.find((o) => o.id === selectedId(value)) ?? null

  const choose = (v: ReviewPickValue) => { onChange(v); setOpen(false) }
  const ROW = POPOVER_ROW

  return (
    <div className="flex flex-col gap-2">
      <button
        ref={btnRef} id={id} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-9 w-full items-center gap-2 rounded-md border bg-white px-3 text-left text-sm dark:bg-gray-900',
          invalid ? 'border-rose-400 dark:border-rose-500' : 'border-gray-300 dark:border-gray-600',
        )}
      >
        {picked
          ? <><ReviewChoiceGlyph item={picked} className="h-4 w-4" /><span className="min-w-0 flex-1 truncate text-gray-900 dark:text-gray-100">{picked.text(t)}</span></>
          : typing !== null
            ? <><PenLine className="h-4 w-4 shrink-0 text-gray-400" /><span className="min-w-0 flex-1 truncate text-gray-900 dark:text-gray-100">{typing || t('demos.review.your_own')}</span></>
            : <span className="min-w-0 flex-1 truncate text-gray-400 dark:text-gray-500">{placeholder ?? t('demos.review.pick_placeholder')}</span>}
        <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
      </button>
      {typing !== null && <WriteIn value={typing} label={label} onChange={(v) => onChange({ writeIn: v })} onCancel={() => onChange(null)} />}
      {open && rect && createPortal(
        <div
          ref={popRef} role="listbox" aria-label={label}
          className={POPOVER}
          style={{ top: rect.top, left: rect.left, width: rect.width }}
        >
          <button type="button" role="option" aria-selected={value === null} className={cn(ROW, 'text-gray-500 dark:text-gray-400')} onClick={() => choose(null)}>
            <span className="h-4 w-4 shrink-0" />{t('demos.review.pick_none')}
          </button>
          {options.map((o) => {
            const on = selectedId(value) === o.id
            return (
              <button key={o.id} type="button" role="option" aria-selected={on} className={ROW} onClick={() => choose({ choiceId: o.id })}>
                <ReviewChoiceGlyph item={o} className="h-4 w-4" />
                <span className="min-w-0 flex-1 truncate">{o.text(t)}</span>
                {on && <Check className="h-4 w-4 shrink-0 text-gray-500" />}
              </button>
            )
          })}
          <div className="my-1 border-t border-gray-200 dark:border-gray-700" />
          <button type="button" role="option" aria-selected={typing !== null} className={ROW} onClick={() => choose({ writeIn: typing ?? '' })}>
            <PenLine className="h-4 w-4 shrink-0 text-gray-400" />{t('demos.review.write_in')}
          </button>
        </div>,
        document.body,
      )}
    </div>
  )
}

/** The form value for a demo's current pick. */
export function pickValue(pick: DemoReviewPick | null): ReviewPickValue {
  if (!pick) return null
  return pick.choiceId ? { choiceId: pick.choiceId } : { writeIn: pick.label ?? '' }
}

/** Whether a value is ready to save: an id, or a name that is not blank. */
export function pickReady(v: ReviewPickValue): boolean {
  return v !== null && ('choiceId' in v || v.writeIn.trim() !== '')
}
