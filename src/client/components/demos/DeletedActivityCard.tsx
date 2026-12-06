import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CalendarX2, CheckCircle2, Link2, Lock, Target, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import type { DemoActivityCandidate, DemoDeletedActivity, DemoSummary } from '../../../shared/demoRecord.js'
import { ERROR_BOX, OK_PILL, formatDemoTime } from './demoUi.js'

// v1.542.0: a demo whose activity was deleted. It says which activity it was (to the owner; a private meeting
// stays unnamed), that the Account and Opportunity stay on the demo, and lets the owner link another activity.

const BOX = 'rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30'

export function DeletedActivityCard({ demoId, deleted, isOwner, onLinked, className }: {
  demoId: string
  deleted: DemoDeletedActivity
  isOwner: boolean
  onLinked: (saved: DemoSummary) => void
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const [picking, setPicking] = useState(false)
  const [candidates, setCandidates] = useState<DemoActivityCandidate[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function open() {
    setPicking(true)
    setError(null)
    if (candidates) return
    const res = await api.get<DemoActivityCandidate[]>(`/api/demos/${demoId}/activity-candidates`)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    setCandidates(res.data)
  }

  async function link(activityId: string) {
    setBusy(activityId)
    setError(null)
    const res = await api.put<DemoSummary>(`/api/demos/${demoId}/activity`, { activityId })
    setBusy(null)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    onLinked(res.data)
  }

  const when = deleted.start ? formatDemoTime(deleted.start, i18n.language) : null
  return (
    <section className={cn(BOX, 'flex flex-col gap-2', className)}>
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
        <CalendarX2 className="h-4 w-4 shrink-0" />{t('demos.deleted_activity.title')}
      </p>
      {isOwner && (
        <p className="flex items-start gap-1.5 text-sm text-gray-900 dark:text-gray-100">
          {deleted.title === null && <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />}
          <span className="min-w-0 break-words line-through decoration-amber-500/70">{deleted.title ?? t('private_meeting.title')}</span>
        </p>
      )}
      {isOwner && when && <p className="text-xs text-gray-600 dark:text-gray-400">{when}</p>}
      <p className="text-xs text-gray-700 dark:text-gray-300">{t('demos.deleted_activity.body', { context: crmCtx })}</p>
      {isOwner && !picking && (
        <Button variant="outline" size="sm" className="self-start" onClick={() => void open()}>
          <Link2 className="h-3.5 w-3.5" />{t('demos.deleted_activity.link')}
        </Button>
      )}
      {isOwner && picking && (
        <div className="flex flex-col gap-1.5 rounded-md border border-gray-200 bg-white p-2 dark:border-gray-700 dark:bg-gray-800">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{t('demos.deleted_activity.pick_title')}</p>
            <button type="button" onClick={() => setPicking(false)} title={t('common.close')} aria-label={t('common.close')} className="rounded p-0.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {!candidates && !error && <div className="flex justify-center py-2"><Spinner /></div>}
          {candidates && candidates.length === 0 && <p className="text-xs text-gray-500 dark:text-gray-400">{t('demos.deleted_activity.none')}</p>}
          {candidates && candidates.length > 0 && (
            <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
              {candidates.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void link(c.id)}
                    className="flex w-full items-start gap-2 rounded-md border border-gray-200 px-2 py-1.5 text-left hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:hover:bg-gray-700/60"
                  >
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gray-400" style={c.typeColor ? { backgroundColor: c.typeColor } : undefined} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">
                        {c.title === null && <Lock className="h-3 w-3 shrink-0 text-gray-400" />}
                        <span className="truncate">{c.title ?? t('private_meeting.title')}</span>
                      </span>
                      <span className="block text-[11px] text-gray-500 dark:text-gray-400">
                        {[formatDemoTime(c.start, i18n.language), c.typeName, c.status === 'submitted' ? t('demos.rail.activity_submitted') : t('demos.rail.activity_draft')].filter(Boolean).join(' · ')}
                      </span>
                      {(c.crmName || c.accountName) && (
                        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1 text-[11px] text-gray-600 dark:text-gray-300">
                          <Target className="h-3 w-3 shrink-0" /><span className="min-w-0 truncate">{c.crmName ?? c.accountName}</span>
                          {c.sameRecord && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.deleted_activity.same_record')}</span>}
                        </span>
                      )}
                    </span>
                    {busy === c.id && <Spinner />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className={ERROR_BOX}><AlertCircle className="h-3.5 w-3.5 shrink-0" />{t(error)}</p>}
    </section>
  )
}
