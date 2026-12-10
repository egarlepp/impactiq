import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronsDownUp, ChevronsUpDown, CirclePause, CirclePlay, FlaskConical, ShieldCheck } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Spinner } from '../ui/spinner.js'
import { cn } from '../../lib/utils.js'
import { PAUSE_EXEMPT_JOBS, type JobPauseSettings, type JobPauseState } from '../../../shared/jobPause.js'

// v1.520.0: Admin → Scheduling's master pause. A manual pause switch and an
// automatic pause while Demo Data is present; the jobs that keep running
// through either are listed (src/shared/jobPause.ts).
// v1.587.0: the card opens collapsed, showing the switches only; the toggle on
// the right reveals what a pause skips and the jobs that keep running.
export function SchedulingPauseCard({ pause, onChanged }: { pause: JobPauseState; onChanged: () => void }) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState<keyof JobPauseSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)

  async function save(patch: Partial<JobPauseSettings>) {
    const key = Object.keys(patch)[0] as keyof JobPauseSettings
    setSaving(key)
    setError(null)
    const res = await api.put('/api/admin/scheduling/pause', patch)
    setSaving(null)
    if (res.error) setError(res.error)
    onChanged()
  }

  const paused = pause.pausedBy !== null
  const statusText = pause.pausedBy === 'manual'
    ? t('admin.scheduling.pause.status_manual')
    : pause.pausedBy === 'demo_mode'
      ? t('admin.scheduling.pause.status_demo')
      : t('admin.scheduling.pause.status_running')

  return (
    <section
      className={cn(
        'rounded-lg border p-4',
        paused
          ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30'
          : 'border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
            {paused
              ? <CirclePause className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              : <CirclePlay className="h-4 w-4 text-green-600 dark:text-green-400" />}
            {t('admin.scheduling.pause.title')}
          </h3>
          <p className={cn('mt-1 text-sm', paused ? 'text-amber-800 dark:text-amber-200' : 'text-gray-600 dark:text-gray-300')}>
            {statusText}
          </p>
          {pause.pausedBy === 'manual' && pause.manualSince && (
            <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
              {t('admin.scheduling.pause.manual_since', { when: new Date(pause.manualSince).toLocaleString() })}
            </p>
          )}
        </div>
        <div className="flex items-start gap-2">
          <button
            type="button"
            disabled={saving !== null}
            onClick={() => void save({ manual: !pause.manual })}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50',
              pause.manual
                ? 'border-green-300 bg-white text-green-700 hover:bg-green-50 dark:border-green-800 dark:bg-gray-900 dark:text-green-400 dark:hover:bg-green-950/40'
                : 'border-amber-300 bg-white text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:bg-gray-900 dark:text-amber-400 dark:hover:bg-amber-950/40',
            )}
          >
            {saving === 'manual'
              ? <Spinner className="h-4 w-4" />
              : pause.manual ? <CirclePlay className="h-4 w-4" /> : <CirclePause className="h-4 w-4" />}
            {pause.manual ? t('admin.scheduling.pause.resume') : t('admin.scheduling.pause.pause_now')}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls="scheduling-pause-details"
            title={expanded ? t('admin.scheduling.pause.collapse') : t('admin.scheduling.pause.expand')}
            aria-label={expanded ? t('admin.scheduling.pause.collapse') : t('admin.scheduling.pause.expand')}
            className="flex h-[34px] w-8 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
          >
            {expanded ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-gray-600 dark:bg-gray-800"
          checked={pause.autoInDemoMode}
          disabled={saving !== null}
          onChange={(e) => void save({ autoInDemoMode: e.target.checked })}
        />
        <span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <FlaskConical className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
            {t('admin.scheduling.pause.auto_label')}
          </span>
          <span className="block text-xs text-gray-500 dark:text-gray-400">
            {pause.demoDataPresent ? t('admin.scheduling.pause.auto_hint_present') : t('admin.scheduling.pause.auto_hint_absent')}
          </span>
        </span>
      </label>

      {expanded && (
      <div id="scheduling-pause-details" className="mt-3 border-t border-gray-200 pt-3 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
        <p>{t('admin.scheduling.pause.what_pauses')}</p>
        <p className="mt-1.5 flex items-center gap-1.5 font-medium text-gray-700 dark:text-gray-300">
          <ShieldCheck className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
          {t('admin.scheduling.pause.keeps_running')}
        </p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {PAUSE_EXEMPT_JOBS.map((k) => (
            <li key={k}><span className="font-mono">{k}</span>: {t(`admin.scheduling.pause.exempt.${k}`)}</li>
          ))}
        </ul>
        <p className="mt-1.5">{t('admin.scheduling.pause.not_jobs')}</p>
      </div>
      )}
      {error && <p className="mt-2 text-xs text-rose-700 dark:text-rose-400">{t(error)}</p>}
    </section>
  )
}
