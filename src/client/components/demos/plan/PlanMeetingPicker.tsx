import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarCheck, CalendarX, Check, ChevronDown, CircleHelp, Lock } from 'lucide-react'
import { groupMeetingsByDay, type DemoMeetingChoice } from '../../../../shared/demoMeeting.js'
import { cn } from '../../../lib/utils.js'
import { DynamicIcon, getIconComponent } from '../../ui/icon-picker.js'
import { Spinner } from '../../ui/spinner.js'
import { localDay } from '../demoUi.js'
import { THEME_SOFT, THEME_TEXT } from './planUi.js'

// v1.574.0: the Outlook meeting on Plan a Demo. Every meeting in the next two
// weeks is listed with its activity type (the logged activity's type, or the
// type the Activities page suggests for it), but only a meeting of a demo
// type can be picked; the rest are grayed out with the reason as a tooltip.

/** A meeting's type as the list shows it. */
export interface PlanMeetingType {
  name: string | null
  color: string | null
  icon: string | null
  /** The type is a demo type (the checkbox on Activity Types). */
  isDemo: boolean
  /** An activity was already logged from the meeting. */
  logged: boolean
  /** A demo is already planned from that activity. */
  hasDemo: boolean
}

/** Why a meeting can't be picked, as a translation key; null when it can. */
export function meetingBlockedReason(type: PlanMeetingType | undefined, loading: boolean): string | null {
  if (!type) return loading ? 'demos.meeting.type_loading' : 'demos.meeting.not_demo_type'
  if (type.hasDemo) return 'demos.meeting.has_demo'
  return type.isDemo ? null : 'demos.meeting.not_demo_type'
}

function TypePill({ type, loading }: { type: PlanMeetingType | undefined; loading: boolean }) {
  const { t } = useTranslation()
  if (!type) {
    return loading
      ? <Spinner className="h-3.5 w-3.5" />
      : <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[11px] text-gray-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400"><CircleHelp className="h-3 w-3" />{t('demos.meeting.no_type')}</span>
  }
  const color = type.color ?? undefined
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-[11px] font-medium text-gray-800 dark:bg-gray-800 dark:text-gray-200"
      style={color ? { borderColor: color } : undefined}
    >
      {getIconComponent(type.icon)
        ? <DynamicIcon name={type.icon} className="h-3 w-3 shrink-0" style={color ? { color } : undefined} />
        : <CircleHelp className="h-3 w-3 shrink-0 text-gray-400" />}
      {type.name ?? t('demos.meeting.no_type')}
      {type.logged && <span className="font-normal text-gray-500 dark:text-gray-400">· {t('demos.meeting.logged')}</span>}
    </span>
  )
}

export function PlanMeetingPicker({ meetings, types, typesLoading, value, currentMissing, allowedId, onPick, disabled }: {
  /** The meetings to list (the caller's own, without those another demo of theirs is on). */
  meetings: DemoMeetingChoice[]
  /** Each meeting's type, by meeting id. */
  types: Map<string, PlanMeetingType>
  typesLoading: boolean
  value: string | null
  /** The demo's own meeting is no longer in the list (moved out of the window, or gone). */
  currentMissing: boolean
  /** The meeting the demo is already on: it stays pickable whatever its type. */
  allowedId: string | null
  onPick: (id: string) => void
  disabled?: boolean
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  const days = groupMeetingsByDay(meetings, localDay)
  const label = (m: DemoMeetingChoice) => [
    new Date(m.start).toLocaleTimeString(i18n.language, { timeStyle: 'short' }),
    m.subject ?? t('demos.meeting.private'),
    t('demos.minutes', { count: m.minutes }),
  ].join(' · ')
  const picked = value ? meetings.find((m) => m.id === value) ?? null : null
  const pick = (id: string) => { onPick(id); setOpen(false) }
  const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(i18n.language, { weekday: 'long', month: 'short', day: 'numeric' })

  return (
    <div ref={ref} className="relative mt-1">
      <button
        type="button" id="demo-meeting" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-left text-sm text-gray-900 hover:border-gray-400 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
      >
        {picked
          ? (
            <>
              {picked.isPrivate ? <Lock className="h-4 w-4 shrink-0 text-gray-500" /> : <CalendarCheck className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />}
              <span className="min-w-0 flex-1 truncate">
                {new Date(picked.start).toLocaleDateString(i18n.language, { weekday: 'short', month: 'short', day: 'numeric' })} · {label(picked)}
              </span>
              <TypePill type={types.get(picked.id)} loading={typesLoading} />
            </>
          )
          : value && currentMissing
            ? <><CalendarCheck className={cn('h-4 w-4 shrink-0', THEME_TEXT)} /><span className="flex-1">{t('demos.meeting.current')}</span></>
            : <><CalendarX className="h-4 w-4 shrink-0 text-gray-400" /><span className="flex-1 text-gray-600 dark:text-gray-300">{t('demos.meeting.none')}</span></>}
        <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
      </button>
      {open && (
        <ul role="listbox" aria-labelledby="demo-meeting" className="absolute left-0 right-0 top-full z-40 mt-1 max-h-96 overflow-y-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-700 dark:bg-gray-900">
          <li
            role="option" aria-selected={!value}
            onClick={() => pick('')}
            className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800"
          >
            <CalendarX className="h-4 w-4 shrink-0 text-gray-400" /><span className="flex-1">{t('demos.meeting.none')}</span>
            {!value && <Check className={cn('h-4 w-4', THEME_TEXT)} />}
          </li>
          {days.map((g) => (
            <li key={g.day} role="presentation">
              <p className="sticky top-0 bg-gray-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">{dayLabel(g.day)}</p>
              <ul role="group">
                {g.meetings.map((m) => {
                  const type = types.get(m.id)
                  const reason = m.id === allowedId ? null : meetingBlockedReason(type, typesLoading)
                  const selected = m.id === value
                  return (
                    <li
                      key={m.id} role="option" aria-selected={selected} aria-disabled={!!reason}
                      title={reason ? t(reason) : undefined}
                      onClick={() => { if (!reason) pick(m.id) }}
                      className={cn(
                        'flex items-center gap-2 px-3 py-2 text-sm',
                        reason ? 'cursor-not-allowed text-gray-500 opacity-50 dark:text-gray-500' : 'cursor-pointer text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-800',
                        selected && THEME_SOFT,
                      )}
                    >
                      {m.isPrivate ? <Lock className="h-3.5 w-3.5 shrink-0 text-gray-500" /> : null}
                      <span className="min-w-0 flex-1 truncate">{label(m)}</span>
                      <TypePill type={type} loading={typesLoading} />
                      {selected && <Check className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />}
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
