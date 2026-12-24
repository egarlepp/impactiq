import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, ListTodo, PenLine, Plus, Save, X } from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { cn } from '../../lib/utils.js'
import { ReviewChoiceGlyph } from './ReviewChoiceGlyph.js'
import { POPOVER, POPOVER_ROW, useAnchoredPopover, useReviewChoices } from './ReviewChoicePicker.js'
import { ERROR_BOX, SIDE_CARD_TONE, formatDemoDay, localDay } from './demoUi.js'
import { reviewChoiceText, type DemoReviewChoice } from '../../../shared/demoReviewChoices.js'
import {
  DEMO_FOLLOW_UPS_MAX, DEMO_FOLLOW_UP_TEXT_MAX, followUpProgress, groupFollowUps,
  type DemoFollowUp, type FollowUpGroup,
} from '../../../shared/demoReview.js'
import type { DemoDetail, DemoSummary } from '../../../shared/demoRecord.js'

// A demo's follow-ups (v1.582.0): the Add menu shared by the Review tab and the rail, and the
// rail's Follow-ups card (progress, then Overdue / Upcoming / Done). A follow-up picked from
// Playbooks → After The Demo → Follow-Ups keeps that item's id and icon; one written in has none.

export function newFollowUpId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `f${Date.now()}${Math.round(Math.random() * 1e6)}`
}

/** A new, open follow-up from a Playbooks item, or a blank one to write in. */
export function followUpFrom(item: DemoReviewChoice | null, t: (k: string) => string): DemoFollowUp {
  return {
    id: newFollowUpId(),
    text: item ? reviewChoiceText(item, t).slice(0, DEMO_FOLLOW_UP_TEXT_MAX) : '',
    done: false,
    due: null,
    choiceId: item?.id ?? null,
    icon: item?.icon ?? null,
    iconColor: item?.iconColor ?? null,
  }
}

/** "Add follow-up": the Follow-Ups items with their icons, then "Write your own". */
export function FollowUpAddMenu({ items, onPick, onWriteIn, disabled, size = 'sm' }: {
  items: readonly DemoReviewChoice[]
  onPick: (item: DemoReviewChoice) => void
  onWriteIn: () => void
  disabled?: boolean
  size?: 'sm' | 'xs'
}) {
  const { t } = useTranslation()
  const { open, setOpen, rect, btnRef, popRef } = useAnchoredPopover(240)
  const list = items.filter((i) => i.kind === 'follow_up')
  return (
    <>
      <Button
        ref={btnRef} type="button" size="sm" variant="outline" disabled={disabled} aria-haspopup="menu" aria-expanded={open}
        className={size === 'xs' ? 'h-7 px-2 text-xs' : undefined} onClick={() => setOpen((o) => !o)}
      >
        <Plus className="h-3.5 w-3.5" />{t('demos.review.follow_up_add')}<ChevronDown className="h-3.5 w-3.5 opacity-60" />
      </Button>
      {open && rect && createPortal(
        <div ref={popRef} role="menu" aria-label={t('demos.review.follow_up_add')} className={POPOVER} style={{ top: rect.top, left: rect.left, width: rect.width }}>
          {list.map((item) => (
            <button key={item.id} type="button" role="menuitem" className={POPOVER_ROW} onClick={() => { setOpen(false); onPick(item) }}>
              <ReviewChoiceGlyph item={item} className="h-4 w-4" />
              <span className="min-w-0 flex-1 truncate">{reviewChoiceText(item, t)}</span>
            </button>
          ))}
          {list.length > 0 && <div className="my-1 border-t border-gray-200 dark:border-gray-700" />}
          <button type="button" role="menuitem" className={POPOVER_ROW} onClick={() => { setOpen(false); onWriteIn() }}>
            <PenLine className="h-4 w-4 shrink-0 text-gray-400" />{t('demos.review.write_in')}
          </button>
        </div>,
        document.body,
      )}
    </>
  )
}

const RAIL_CARD = `rounded-lg border p-3 ${SIDE_CARD_TONE}`
const RAIL_TITLE = 'flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-200'
const MUTED = 'text-xs text-gray-500 dark:text-gray-400'
const GROUP_LOOK: Record<FollowUpGroup, string> = {
  overdue: 'text-rose-700 dark:text-rose-300',
  upcoming: 'text-gray-600 dark:text-gray-300',
  done: 'text-emerald-700 dark:text-emerald-300',
}

function FollowUpRow({ f, canTick, busy, today, onTick }: { f: DemoFollowUp; canTick: boolean; busy: boolean; today: string; onTick: (done: boolean) => void }) {
  const { i18n } = useTranslation()
  const late = !f.done && f.due !== null && f.due < today
  return (
    <li>
      <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input
          type="checkbox" checked={f.done} disabled={!canTick || busy} onChange={(e) => onTick(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900"
        />
        {f.icon && <ReviewChoiceGlyph item={f} className="mt-0.5 h-3.5 w-3.5" />}
        <span className={cn('min-w-0 flex-1 break-words', f.done && 'text-gray-400 line-through dark:text-gray-500')}>
          {f.text}
          {f.due && <span className={cn('block text-xs no-underline', late ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400')}>{formatDemoDay(f.due, i18n.language)}</span>}
        </span>
      </label>
    </li>
  )
}

/**
 * The rail's Follow-ups card: a progress bar, then Overdue, Upcoming and Done (folded). The owner
 * ticks one off or adds one here; each change saves the follow-ups alone.
 */
export function DemoFollowUpsCard({ demo, onSaved }: { demo: DemoDetail; onSaved: (saved: DemoSummary) => void }) {
  const { t } = useTranslation()
  const { items } = useReviewChoices(demo.id, demo.isOwner)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ text: string; due: string } | null>(null)
  const [showDone, setShowDone] = useState(false)
  const today = localDay(new Date().toISOString())
  const groups = groupFollowUps(demo.followUps, today)
  const progress = followUpProgress(demo.followUps)
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0
  const full = demo.followUps.length >= DEMO_FOLLOW_UPS_MAX

  if (!demo.isOwner && demo.followUps.length === 0) return null

  async function save(list: DemoFollowUp[]): Promise<boolean> {
    setBusy(true)
    setError(null)
    const res = await api.patch<DemoSummary>(`/api/demos/${demo.id}/review`, { followUps: list })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return false }
    onSaved(res.data)
    return true
  }
  const tick = (id: string, done: boolean) => void save(demo.followUps.map((f) => (f.id === id ? { ...f, done } : f)))
  const addDraft = async () => {
    if (!draft || !draft.text.trim()) return
    const ok = await save([...demo.followUps, { ...followUpFrom(null, t), text: draft.text.trim(), due: draft.due || null }])
    if (ok) setDraft(null)
  }

  return (
    <section className={RAIL_CARD} aria-label={t('demos.follow_ups.title')}>
      <CardBar pad="sm">
        <h3 className={RAIL_TITLE}><ListTodo className="h-3.5 w-3.5" />{t('demos.follow_ups.title')}</h3>
      </CardBar>
      {progress.total > 0 ? (
        <div className="mb-2">
          <div className="flex items-center justify-between">
            <span className={MUTED}>{t('demos.lifecycle.follow_ups', progress)}</span>
            <span className="text-xs font-medium tabular-nums text-gray-700 dark:text-gray-300">{pct}%</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('demos.follow_ups.progress')}>
            <div className="h-full rounded-full bg-emerald-500 transition-[width] dark:bg-emerald-400" style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : <p className={cn(MUTED, 'mb-2')}>{t('demos.review.follow_ups_empty')}</p>}

      {(['overdue', 'upcoming'] as const).map((g) => groups[g].length > 0 && (
        <div key={g} className="mt-2">
          <p className={cn('mb-1 flex items-center gap-1 text-xs font-semibold', GROUP_LOOK[g])}>
            {g === 'overdue' ? <AlertCircle className="h-3.5 w-3.5" /> : <CalendarClock className="h-3.5 w-3.5" />}
            {t(`demos.follow_ups.group.${g}`)} <span className="font-normal tabular-nums">({groups[g].length})</span>
          </p>
          <ul className="flex flex-col gap-1">
            {groups[g].map((f) => <FollowUpRow key={f.id} f={f} canTick={demo.isOwner} busy={busy} today={today} onTick={(done) => tick(f.id, done)} />)}
          </ul>
        </div>
      ))}
      {groups.done.length > 0 && (
        <div className="mt-2">
          <button type="button" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)} className={cn('mb-1 flex items-center gap-1 text-xs font-semibold', GROUP_LOOK.done)}>
            {showDone ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <CheckCircle2 className="h-3.5 w-3.5" />{t('demos.follow_ups.group.done')} <span className="font-normal tabular-nums">({groups.done.length})</span>
          </button>
          {showDone && (
            <ul className="flex flex-col gap-1">
              {groups.done.map((f) => <FollowUpRow key={f.id} f={f} canTick={demo.isOwner} busy={busy} today={today} onTick={(done) => tick(f.id, done)} />)}
            </ul>
          )}
        </div>
      )}

      {demo.isOwner && draft && (
        <div className="mt-3 flex flex-col gap-1.5">
          <Input
            className="h-8 text-sm" autoFocus value={draft.text} maxLength={DEMO_FOLLOW_UP_TEXT_MAX} placeholder={t('demos.review.follow_up_placeholder')}
            aria-label={t('demos.review.follow_up_text')} onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addDraft() } }}
          />
          <div className="flex items-center gap-1.5">
            <Input type="date" className="h-8 min-w-0 flex-1 text-sm" value={draft.due} aria-label={t('demos.review.follow_up_due')} title={t('demos.review.follow_up_due')} onChange={(e) => setDraft({ ...draft, due: e.target.value })} />
            <Button type="button" size="sm" className="h-8" disabled={busy || !draft.text.trim()} onClick={() => void addDraft()} aria-label={t('demos.follow_ups.add_save')} title={t('demos.follow_ups.add_save')}><Save className="h-3.5 w-3.5" /></Button>
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setDraft(null)} aria-label={t('demos.review.write_in_cancel')} title={t('demos.review.write_in_cancel')}><X className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
      )}
      {demo.isOwner && !draft && (
        <div className="mt-3">
          <FollowUpAddMenu
            items={items} size="xs" disabled={busy || full}
            onPick={(item) => void save([...demo.followUps, followUpFrom(item, t)])}
            onWriteIn={() => setDraft({ text: '', due: '' })}
          />
        </div>
      )}
      {error && <div className={cn(ERROR_BOX, 'mt-2')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
    </section>
  )
}
