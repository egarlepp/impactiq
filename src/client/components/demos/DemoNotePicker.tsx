import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ChevronDown, ChevronRight, Lock, NotebookPen, Search, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { cn } from '../../lib/utils.js'
import { DEMO_ATTACHED_NOTES_MAX, type DemoNoteRef } from '../../../shared/demoRecord.js'
import { ERROR_BOX, MUTED_PILL, formatDemoTime } from './demoUi.js'

// Attach notes from My Notes to a demo as prep material (Plan a Demo, next to
// the typed prep notes). Lists the presenter's own notes, newest first; the
// list is fetched the first time the picker is opened.

const HINT = 'text-xs text-gray-500 dark:text-gray-400'

/** Markdown marks taken out, for a one-glance preview. */
const plain = (body: string): string => body.replace(/[*_`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim()

export function NoteTitle({ note }: { note: Pick<DemoNoteRef, 'activityTitle' | 'activityIsPrivateMeeting' | 'activityDate' | 'isPrivate'> }) {
  const { t, i18n } = useTranslation()
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-gray-900 dark:text-gray-100">
        {note.activityIsPrivateMeeting && <Lock className="h-3 w-3 shrink-0" />}
        <span className="truncate">{note.activityIsPrivateMeeting ? t('activity.private_meeting.title') : note.activityTitle}</span>
      </span>
      {note.activityDate && <span className={HINT}>{formatDemoTime(note.activityDate, i18n.language)}</span>}
      {note.isPrivate && <span className={MUTED_PILL}><Lock className="h-3 w-3" />{t('demos.notes.private')}</span>}
    </span>
  )
}

export function DemoNotePicker({ value, onChange, attached }: {
  /** The attached note ids, in order. */
  value: string[]
  onChange: (next: string[]) => void
  /** Notes already on the demo, so they show before (or without) the list being loaded. */
  attached: DemoNoteRef[]
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [choices, setChoices] = useState<DemoNoteRef[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!open || choices) return
    let cancelled = false
    void api.get<DemoNoteRef[]>('/api/demos/notes').then((res) => {
      if (cancelled) return
      if (res.data) setChoices(res.data)
      else setError(res.error ?? 'errors.network')
    })
    return () => { cancelled = true }
  }, [open, choices])

  const known = useMemo(() => new Map([...attached, ...(choices ?? [])].map((n) => [n.id, n])), [attached, choices])
  const picked = value.map((id) => known.get(id)).filter((n): n is DemoNoteRef => !!n)
  const full = value.length >= DEMO_ATTACHED_NOTES_MAX
  const q = query.trim().toLowerCase()
  const shown = (choices ?? []).filter((n) => !q || plain(n.body).toLowerCase().includes(q) || (!n.activityIsPrivateMeeting && (n.activityTitle ?? '').toLowerCase().includes(q)))
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])

  return (
    <div className="flex flex-col gap-2">
      {picked.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {picked.map((n) => (
            <li key={n.id} className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 dark:border-indigo-800 dark:bg-indigo-950/40">
              <NotebookPen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="min-w-0 flex-1">
                <NoteTitle note={n} />
                <span className="mt-0.5 line-clamp-2 block text-xs text-gray-600 dark:text-gray-300">{plain(n.body)}</span>
              </span>
              <button type="button" onClick={() => toggle(n.id)} title={t('demos.notes.remove')} aria-label={t('demos.notes.remove')} className="rounded p-0.5 text-gray-500 hover:bg-indigo-100 dark:text-gray-400 dark:hover:bg-indigo-900/60">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button type="button" size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <NotebookPen className="h-3.5 w-3.5" />{t('demos.notes.attach')}
        </Button>
      </div>
      {open && (
        <div className="rounded-md border border-gray-200 p-2 dark:border-gray-700">
          {error ? (
            <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>
          ) : !choices ? (
            <div className="flex justify-center p-4"><Spinner /></div>
          ) : choices.length === 0 ? (
            <p className={HINT}>{t('demos.notes.none')}</p>
          ) : (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                <Input className="pl-7" value={query} placeholder={t('demos.notes.search')} aria-label={t('demos.notes.search')} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <ul className="mt-2 flex max-h-64 flex-col gap-1 overflow-y-auto">
                {shown.map((n) => {
                  const on = value.includes(n.id)
                  const off = !on && full
                  return (
                    <li key={n.id}>
                      <label className={cn(
                        'flex items-start gap-2 rounded-md border px-2 py-1.5',
                        on ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/40' : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-900',
                        off ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                      )}>
                        <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-gray-600" checked={on} disabled={off} onChange={() => toggle(n.id)} />
                        <span className="min-w-0 flex-1">
                          <NoteTitle note={n} />
                          <span className="mt-0.5 line-clamp-2 block text-xs text-gray-600 dark:text-gray-300">{plain(n.body)}</span>
                        </span>
                      </label>
                    </li>
                  )
                })}
                {shown.length === 0 && <li className={HINT}>{t('demos.notes.no_match')}</li>}
              </ul>
              <p className={cn(HINT, 'mt-2')}>{t('demos.notes.hint', { max: DEMO_ATTACHED_NOTES_MAX })}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
