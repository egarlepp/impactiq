import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowDownToLine, Check, Loader2, Lock, Sparkles, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { DRAFT_NOTES_MAX_CHARS, type DraftDescriptionResult, type DraftDescriptionStatus } from '../../../shared/draftDescription.js'

// Draft With AI on the activity form's Event description (v1.616.0). One AI
// call per click; the draft shows under the field and changes nothing until
// the owner takes it, and is saved only when they save the form.

interface DraftSource {
  /** Set for a saved activity; the server reads its notes. */
  activityId: string | null
  teamId: string
  title: string
  activityTypeId: string | null
  isPrivateMeeting: boolean
  /** Notes typed on a new activity's form. */
  notes: string
}

export function useDraftDescription(source: DraftSource, enabled: boolean) {
  const { activityId, teamId } = source
  const [status, setStatus] = useState<DraftDescriptionStatus | null>(null)
  const [draft, setDraft] = useState<DraftDescriptionResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A reply for an activity that is no longer open is dropped.
  const generation = useRef(0)

  useEffect(() => {
    generation.current += 1
    const mine = generation.current
    setStatus(null); setDraft(null); setError(null); setBusy(false)
    if (!enabled || (!activityId && !teamId)) return
    const scope = activityId ? `activityId=${encodeURIComponent(activityId)}` : `teamId=${encodeURIComponent(teamId)}`
    void api.get<DraftDescriptionStatus>(`/api/ai/draft-description?${scope}`).then((res) => {
      if (generation.current === mine) setStatus(res.data ?? null)
    })
    return () => { generation.current += 1 }
  }, [enabled, activityId, teamId])

  async function run() {
    const mine = generation.current
    setBusy(true); setError(null); setDraft(null)
    const res = await api.post<DraftDescriptionResult>('/api/ai/draft-description', activityId
      ? { activityId }
      : { teamId, notes: source.notes.slice(0, DRAFT_NOTES_MAX_CHARS), title: source.title, activityTypeId: source.activityTypeId, isPrivateMeeting: source.isPrivateMeeting })
    if (generation.current !== mine) return
    setBusy(false)
    if (res.data) setDraft(res.data)
    else setError(res.error ?? 'errors.draft_description.failed')
  }

  return {
    visible: status?.visible === true,
    blockedReason: status?.blockedReason ?? null,
    needsNotes: !activityId && !source.notes.trim(),
    busy, draft, error, run,
    close: () => { setDraft(null); setError(null) },
  }
}

type DraftState = ReturnType<typeof useDraftDescription>

export function DraftDescriptionButton({ state }: { state: DraftState }) {
  const { t } = useTranslation()
  if (!state.visible) return null
  const why = state.blockedReason
    ? t(`activity.form.draft_blocked.${state.blockedReason}`)
    : state.needsNotes ? t('activity.form.draft_needs_notes') : t('activity.form.draft_tip')
  return (
    <span className="ml-auto" title={why}>
      <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={state.busy || !!state.blockedReason || state.needsNotes} onClick={() => void state.run()}>
        {state.busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}
        {state.busy ? t('activity.form.draft_busy') : t('activity.form.draft_button')}
      </Button>
    </span>
  )
}

export function DraftDescriptionPanel({ state, current, onUse }: { state: DraftState; current: string; onUse: (text: string) => void }) {
  const { t } = useTranslation()
  if (state.error) {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />{t(state.error)}
      </p>
    )
  }
  const draft = state.draft
  if (!draft) return null
  const hasText = current.trim().length > 0
  const take = (text: string) => { onUse(text); state.close() }
  return (
    <div role="status" className="flex flex-col gap-2 rounded-md border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/60">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-gray-700 dark:text-gray-200">
        <Sparkles className="h-3.5 w-3.5" />{t('activity.form.draft_title')}
        <span className="font-normal text-gray-500 dark:text-gray-400">
          {t('activity.form.draft_sources', { notes: draft.sources.notes, aiNotes: draft.sources.aiNotes })}
        </span>
      </p>
      <p className="whitespace-pre-wrap text-sm text-gray-900 dark:text-gray-100">{draft.text}</p>
      {draft.sources.privateSkipped > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <Lock className="h-3 w-3 shrink-0" />{t('activity.form.draft_private_skipped')}
        </p>
      )}
      {draft.truncated && (
        <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <AlertCircle className="h-3 w-3 shrink-0" />{t('activity.form.draft_truncated')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" className="h-7 text-xs" onClick={() => take(draft.text)}>
          <Check className="mr-1 h-3.5 w-3.5" />{hasText ? t('activity.form.draft_replace') : t('activity.form.draft_use')}
        </Button>
        {hasText && (
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => take(`${current.trimEnd()}\n\n${draft.text}`)}>
            <ArrowDownToLine className="mr-1 h-3.5 w-3.5" />{t('activity.form.draft_add_below')}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={state.close}>
          <X className="mr-1 h-3.5 w-3.5" />{t('activity.form.draft_discard')}
        </Button>
      </div>
    </div>
  )
}
