import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle, BellRing, Check, ClipboardPaste, FileText, Link2, MessageSquareText, PhoneCall, RefreshCw, Trash2, Upload, X,
} from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import type { GongSuggestion } from '../../../shared/gong.js'
import { cleanTranscriptText } from '../../../shared/demoAssessment.js'
import {
  DEMO_TRANSCRIPT_FILE_ACCEPT, DEMO_TRANSCRIPT_FILE_MAX_BYTES, DEMO_TRANSCRIPT_MAX_CHARS, DEMO_TRANSCRIPT_MIN_CHARS, DEMO_TRANSCRIPT_NAME_MAX,
  demoTranscriptAttached, demoTranscriptCardShown, demoTranscriptReminder,
  type DemoLinkedCall, type DemoTranscriptKind, type DemoTranscriptView,
} from '../../../shared/demoTranscript.js'
import { ERROR_BOX, MUTED_PILL, SIDE_CARD_TONE, formatDemoTime } from './demoUi.js'

// A demo's call transcript (v1.583.0, src/shared/demoTranscript.ts): the card
// (on the rail and on the Coaching tab) and the Attach dialog. A file or pasted
// text is kept with the demo; a provider call is linked to the demo's activity
// through the activity Transcripts routes and stays with the provider. Every
// change raises CHANGED so the rail, Coaching and the wrap-up all re-read.

const CHANGED = 'impactiq:demo-transcript-changed'

export function notifyDemoTranscriptChanged(demoId: string): void {
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: demoId }))
}

/** Calls `fn` whenever this demo's transcript changes. */
export function useDemoTranscriptChanged(demoId: string, fn: () => void): void {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const handler = (e: Event) => { if ((e as CustomEvent<string>).detail === demoId) ref.current() }
    window.addEventListener(CHANGED, handler)
    return () => window.removeEventListener(CHANGED, handler)
  }, [demoId])
}

/** The transcript card's data for this demo, re-read whenever it changes. */
export function useDemoTranscript(demoId: string): { view: DemoTranscriptView | null; error: string | null } {
  const [state, setState] = useState<{ id: string; view: DemoTranscriptView | null; error: string | null } | null>(null)
  const [tick, setTick] = useState(0)
  useDemoTranscriptChanged(demoId, () => setTick((n) => n + 1))
  useEffect(() => {
    let stale = false
    void api.get<DemoTranscriptView>(`/api/demos/${demoId}/transcript`).then((res) => {
      if (!stale) setState({ id: demoId, view: res.data ?? null, error: res.data ? null : res.error ?? 'errors.network' })
    })
    return () => { stale = true }
  }, [demoId, tick])
  if (!state || state.id !== demoId) return { view: null, error: null }
  return { view: state.view, error: state.error }
}

type Tab = 'provider' | DemoTranscriptKind

const TAB_ICON = { provider: PhoneCall, upload: Upload, paste: ClipboardPaste } as const
const MUTED = 'text-xs text-gray-500 dark:text-gray-400'
const CALL_ROW = 'flex w-full items-start gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors'

function minutes(durationS: number | null): number | null {
  return durationS === null ? null : Math.max(1, Math.round(durationS / 60))
}

function CallLine({ call }: { call: Pick<DemoLinkedCall, 'title' | 'startedAt' | 'durationS'> & { partyCount?: number } }) {
  const { t, i18n } = useTranslation()
  const mins = minutes(call.durationS)
  return (
    <div className="min-w-0 flex-1">
      <p className="break-words font-medium text-gray-900 dark:text-gray-100">{call.title || t('demos.transcript.untitled_call')}</p>
      <p className={MUTED}>
        {[
          call.startedAt ? formatDemoTime(call.startedAt, i18n.language) : null,
          mins !== null ? t('demos.transcript.minutes', { count: mins }) : null,
          call.partyCount !== undefined ? t('demos.transcript.people', { count: call.partyCount }) : null,
        ].filter(Boolean).join(' · ')}
      </p>
    </div>
  )
}

function ProviderTab({ activityId, picked, onPick }: { activityId: string; picked: string | null; onPick: (id: string) => void }) {
  const { t } = useTranslation()
  const [state, setState] = useState<{ list: GongSuggestion[] | null; error: string | null } | null>(null)
  useEffect(() => {
    let stale = false
    void api.get<GongSuggestion[]>(`/api/gong/activities/${activityId}/suggestions`).then((res) => {
      if (!stale) setState({ list: res.data ?? null, error: res.data ? null : res.error ?? 'errors.network' })
    })
    return () => { stale = true }
  }, [activityId])
  if (!state) return <div className="flex justify-center py-6"><Spinner /></div>
  if (state.error) return <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(state.error, { defaultValue: state.error })}</span></div>
  const list = state.list ?? []
  return (
    <div className="flex flex-col gap-2">
      <p className={MUTED}>{t('demos.transcript.provider_hint')}</p>
      {list.length === 0 && <p className="rounded-md border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500 dark:border-gray-600 dark:text-gray-400">{t('demos.transcript.provider_none')}</p>}
      {list.map((c) => (
        <button
          key={c.id} type="button" aria-pressed={picked === c.id} onClick={() => onPick(c.id)}
          className={cn(CALL_ROW, picked === c.id
            ? 'border-indigo-500 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-950/40'
            : 'border-gray-200 bg-white hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:hover:bg-gray-800')}
        >
          <PhoneCall className={cn('mt-0.5 h-4 w-4 shrink-0', picked === c.id ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-400')} />
          <CallLine call={c} />
          <span className={MUTED_PILL}><Check className="h-3 w-3" />{t('demos.transcript.match', { score: c.score })}</span>
        </button>
      ))}
      <p className={cn(MUTED, 'flex items-start gap-1.5')}><Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('demos.transcript.provider_link_note')}</p>
    </div>
  )
}

/**
 * The Attach dialog: the transcript provider's calls (when the demo's activity
 * can take one), a file, or pasted text. Attaching replaces what was attached.
 */
export function DemoTranscriptDialog({ demoId, view, open, startTab, onClose }: {
  demoId: string; view: DemoTranscriptView; open: boolean; startTab: Tab; onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const tabs: Tab[] = view.providerActivityId ? ['provider', 'upload', 'paste'] : ['upload', 'paste']
  const [tab, setTab] = useState<Tab>(startTab)
  const [picked, setPicked] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const activeTab = tabs.includes(tab) ? tab : tabs[0]!

  useEffect(() => {
    if (!open) return
    setTab(startTab); setPicked(null); setText(''); setFileName(null); setError(null)
  }, [open, startTab])

  const cleaned = activeTab === 'provider' ? '' : cleanTranscriptText(text)
  const tooShort = cleaned.length < DEMO_TRANSCRIPT_MIN_CHARS
  const tooLong = cleaned.length > DEMO_TRANSCRIPT_MAX_CHARS
  const ready = activeTab === 'provider' ? picked !== null : !tooShort && !tooLong && (activeTab === 'paste' || fileName !== null)

  async function pickFile(file: File | undefined) {
    if (!file) return
    setError(null)
    if (file.size > DEMO_TRANSCRIPT_FILE_MAX_BYTES) { setError('demos.coaching.file_too_large'); return }
    setText(await file.text())
    setFileName(file.name.slice(0, DEMO_TRANSCRIPT_NAME_MAX))
  }

  async function attach() {
    setBusy(true)
    setError(null)
    if (activeTab === 'provider') {
      const linked = await api.post<{ ok: true }>(`/api/gong/activities/${view.providerActivityId}/calls`, { gongCallId: picked })
      if (!linked.data) { setBusy(false); setError(linked.error ?? 'errors.network'); return }
      // A kept file or paste would win over the call, so the call replaces it.
      if (view.stored) await api.delete(`/api/demos/${demoId}/transcript`)
    } else {
      const res = await api.put<DemoTranscriptView>(`/api/demos/${demoId}/transcript`, { kind: activeTab, fileName: activeTab === 'upload' ? fileName : null, text: cleaned })
      if (!res.data) { setBusy(false); setError(res.error ?? 'errors.network'); return }
    }
    setBusy(false)
    notifyDemoTranscriptChanged(demoId)
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('demos.transcript.dialog_title')} titleIcon={MessageSquareText}>
      <div className="flex flex-col gap-3">
        <div role="tablist" aria-label={t('demos.transcript.dialog_title')} className="flex flex-wrap gap-1 border-b border-gray-200 dark:border-gray-700">
          {tabs.map((k) => {
            const Icon = TAB_ICON[k]
            return (
              <button
                key={k} type="button" role="tab" aria-selected={activeTab === k} onClick={() => { setTab(k); setError(null) }}
                className={cn('-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium',
                  activeTab === k ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300' : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200')}
              >
                <Icon className="h-3.5 w-3.5" />{t(`demos.transcript.tab.${k}`)}
              </button>
            )
          })}
        </div>

        {activeTab === 'provider' && view.providerActivityId && <ProviderTab activityId={view.providerActivityId} picked={picked} onPick={setPicked} />}

        {activeTab === 'upload' && (
          <div className="flex flex-col gap-2">
            <p className={MUTED}>{t('demos.transcript.upload_hint')}</p>
            <input ref={fileInput} type="file" accept={DEMO_TRANSCRIPT_FILE_ACCEPT} className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = '' }} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}><Upload className="h-3.5 w-3.5" />{t('demos.transcript.choose_file')}</Button>
              {fileName && (
                <span className={MUTED_PILL}>
                  <FileText className="h-3 w-3" />{fileName}
                  <button type="button" aria-label={t('demos.coaching.clear')} title={t('demos.coaching.clear')} onClick={() => { setText(''); setFileName(null) }}><X className="h-3 w-3" /></button>
                </span>
              )}
            </div>
          </div>
        )}

        {activeTab === 'paste' && (
          <div className="flex flex-col gap-2">
            <p className={MUTED}>{t('demos.transcript.paste_hint')}</p>
            <Textarea rows={10} value={text} aria-label={t('demos.coaching.paste_label')} placeholder={t('demos.coaching.paste_placeholder')} disabled={busy} onChange={(e) => setText(e.target.value)} />
          </div>
        )}

        {activeTab !== 'provider' && (fileName !== null || activeTab === 'paste') && (
          <p className={cn(MUTED, (tooLong || (tooShort && text.length > 0)) && 'font-semibold text-red-600 dark:text-red-400')}>
            {tooShort && text.length > 0
              ? t('demos.transcript.too_short', { min: DEMO_TRANSCRIPT_MIN_CHARS.toLocaleString(i18n.language) })
              : t('demos.coaching.chars', { used: cleaned.length.toLocaleString(i18n.language), max: DEMO_TRANSCRIPT_MAX_CHARS.toLocaleString(i18n.language) })}
          </p>
        )}
        {activeTab !== 'provider' && <p className={MUTED}>{t('demos.transcript.kept_note')}</p>}

        {error && <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}

        <div className="flex justify-end gap-2 border-t border-gray-200 pt-3 dark:border-gray-700">
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}><X className="h-3.5 w-3.5" />{t('common.cancel')}</Button>
          <Button type="button" size="sm" disabled={busy || !ready} onClick={() => void attach()}>
            {busy ? <Spinner className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}{t('demos.transcript.attach')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

/** What is attached, with Replace and Remove; or, with nothing attached, the ways to attach one. */
function TranscriptBody({ demoId, view, reminder, compact }: { demoId: string; view: DemoTranscriptView; reminder: boolean; compact: boolean }) {
  const { t, i18n } = useTranslation()
  const [dialog, setDialog] = useState<Tab | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const attached = demoTranscriptAttached(view)
  const firstTab: Tab = view.providerActivityId ? 'provider' : 'upload'

  const remove = useCallback(async () => {
    const callsOnly = !view.stored
    if (!window.confirm(t(callsOnly ? 'demos.transcript.remove_calls_confirm' : 'demos.transcript.remove_confirm'))) return
    setBusy(true)
    setError(null)
    let failed: string | null = null
    if (view.stored) {
      const res = await api.delete<DemoTranscriptView>(`/api/demos/${demoId}/transcript`)
      if (!res.data) failed = res.error ?? 'errors.network'
    } else if (view.providerActivityId) {
      for (const call of view.calls) {
        const res = await api.delete<{ ok: true }>(`/api/gong/activities/${view.providerActivityId}/calls/${encodeURIComponent(call.id)}`)
        if (!res.data) { failed = res.error ?? 'errors.network'; break }
      }
    }
    setBusy(false)
    if (failed) setError(failed)
    notifyDemoTranscriptChanged(demoId)
  }, [demoId, t, view])

  return (
    <>
      {attached ? (
        <div className="flex flex-col gap-2">
          {view.stored ? (
            <div className={cn(CALL_ROW, 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900')}>
              {view.stored.kind === 'upload' ? <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" /> : <ClipboardPaste className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />}
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium text-gray-900 dark:text-gray-100">{view.stored.fileName ?? t('demos.transcript.pasted_text')}</p>
                <p className={MUTED}>
                  {t(view.stored.kind === 'upload' ? 'demos.transcript.uploaded_on' : 'demos.transcript.pasted_on', {
                    when: formatDemoTime(view.stored.attachedAt, i18n.language), chars: view.stored.chars.toLocaleString(i18n.language),
                  })}
                </p>
              </div>
            </div>
          ) : view.calls.map((c) => (
            <div key={c.id} className={cn(CALL_ROW, 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900')}>
              <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <CallLine call={c} />
              <span className={MUTED_PILL}><Link2 className="h-3 w-3" />{t('demos.transcript.linked')}</span>
            </div>
          ))}
          <p className={MUTED}>{t('demos.transcript.used_by')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setDialog(firstTab)}><RefreshCw className="h-3.5 w-3.5" />{t('demos.transcript.replace')}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>
              {busy ? <Spinner className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}{t('demos.transcript.remove')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {reminder && (
            <div>
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('demos.transcript.reminder_title')}</p>
              <p className={MUTED}>{t('demos.transcript.reminder_hint')}</p>
            </div>
          )}
          {!reminder && <p className={MUTED}>{t('demos.transcript.none')}</p>}
          <div className={cn('flex gap-2', compact ? 'flex-col' : 'flex-wrap')}>
            {view.providerActivityId && (
              <Button type="button" size="sm" className={cn(compact && 'justify-start')} onClick={() => setDialog('provider')}><PhoneCall className="h-3.5 w-3.5" />{t('demos.transcript.from_provider')}</Button>
            )}
            <Button type="button" size="sm" variant={view.providerActivityId ? 'outline' : 'default'} className={cn(compact && 'justify-start')} onClick={() => setDialog('upload')}><Upload className="h-3.5 w-3.5" />{t('demos.transcript.upload')}</Button>
            <Button type="button" size="sm" variant="outline" className={cn(compact && 'justify-start')} onClick={() => setDialog('paste')}><ClipboardPaste className="h-3.5 w-3.5" />{t('demos.transcript.paste')}</Button>
          </div>
        </div>
      )}
      {error && <div className={cn(ERROR_BOX, 'mt-2')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
      <DemoTranscriptDialog demoId={demoId} view={view} open={dialog !== null} startTab={dialog ?? firstTab} onClose={() => setDialog(null)} />
    </>
  )
}

const RAIL_CARD = `rounded-lg border p-3 ${SIDE_CARD_TONE}`
const RAIL_TITLE = 'flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide'

/** The rail's Call transcript card: owner only, once the demo has ended; a reminder while nothing is attached. */
export function DemoTranscriptRailCard({ demo }: { demo: { id: string; isOwner: boolean; runEndedAt: string | null; disposition: string | null } }) {
  const { t } = useTranslation()
  const { view } = useDemoTranscript(demo.id)
  if (!demo.isOwner || !view?.visible) return null
  const attached = demoTranscriptAttached(view)
  if (!demoTranscriptCardShown(demo, attached)) return null
  const reminder = demoTranscriptReminder(demo, attached)
  return (
    <section
      className={cn(RAIL_CARD, reminder && 'border-indigo-400 shadow-[inset_3px_0_0_0] shadow-indigo-500 dark:border-indigo-500 dark:shadow-indigo-400')}
      aria-label={t('demos.transcript.title')}
    >
      <CardBar pad="sm">
        <h3 className={cn(RAIL_TITLE, reminder ? 'text-indigo-700 dark:text-indigo-300' : 'text-gray-500 dark:text-gray-200')}>
          {reminder ? <BellRing className="h-3.5 w-3.5" /> : <MessageSquareText className="h-3.5 w-3.5" />}{t('demos.transcript.title')}
        </h3>
      </CardBar>
      <TranscriptBody demoId={demo.id} view={view} reminder={reminder} compact />
    </section>
  )
}

/** The Coaching tab's Call transcript card, shown once something is attached. */
export function DemoTranscriptCard({ demoId, view, className }: { demoId: string; view: DemoTranscriptView; className?: string }) {
  const { t } = useTranslation()
  return (
    <section className={className}>
      <CardBar>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <MessageSquareText className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.transcript.title')}
        </h3>
      </CardBar>
      <TranscriptBody demoId={demoId} view={view} reminder={false} compact={false} />
    </section>
  )
}

/** A button that opens the Attach dialog on its first tab. */
export function AttachTranscriptButton({ demoId, view, size = 'sm' }: { demoId: string; view: DemoTranscriptView; size?: 'sm' | 'default' }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" size={size} onClick={() => setOpen(true)}><MessageSquareText className="h-3.5 w-3.5" />{t('demos.transcript.attach_button')}</Button>
      <DemoTranscriptDialog demoId={demoId} view={view} open={open} startTab={view.providerActivityId ? 'provider' : 'upload'} onClose={() => setOpen(false)} />
    </>
  )
}
