import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, X } from 'lucide-react'
import { api } from '../../../lib/api.js'
import { useTeam, type ActivityType } from '../../../hooks/useTeam.js'
import type { Activity } from '../../../hooks/useActivities.js'
import { ActivityForm } from '../../activities/ActivityForm.js'
import { Spinner } from '../../ui/spinner.js'
import { ERROR_BOX } from '../demoUi.js'

// The edit icon on "The activity you clicked" (v1.539.0): the activity's own
// edit drawer, the one the Activities page opens, drawn over Plan a Demo so
// the plan being filled in is never left or lost. The row comes from the same
// list the Activities page reads (the caller's own activities), so the drawer
// gets every field it shows there.

/** The list route returns the 7 days from weekStart; starting a day early keeps the activity inside it in any timezone. */
function weekStartAround(start: string): string {
  return new Date(new Date(start).getTime() - 24 * 60 * 60 * 1000).toISOString()
}

export function PlanActivityEdit({ activityId, teamId, start, onClose, onSaved }: {
  activityId: string
  teamId: string
  start: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { active, activityTypes: activeTypes } = useTeam()
  const [row, setRow] = useState<Activity | null>(null)
  const [types, setTypes] = useState<ActivityType[] | null>(active?.id === teamId ? activeTypes : null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams({ teamId, weekStart: weekStartAround(start) })
    void api.get<Activity[]>(`/api/activities?${params.toString()}`).then((res) => {
      if (cancelled) return
      const match = res.data?.find((a) => a.id === activityId) ?? null
      if (!match) { setError(res.error ?? 'errors.not_found'); return }
      setRow(match)
    })
    return () => { cancelled = true }
  }, [activityId, teamId, start])

  // The activity's team is usually the one picked in the header; another team's types are read for the drawer.
  useEffect(() => {
    if (types) return
    let cancelled = false
    void api.get<ActivityType[]>(`/api/teams/${encodeURIComponent(teamId)}/activity-types`).then((res) => {
      if (cancelled) return
      if (!res.data) { setError(res.error ?? 'errors.network'); return }
      setTypes(res.data)
    })
    return () => { cancelled = true }
  }, [teamId, types])

  if (error) {
    return (
      <div className={ERROR_BOX} role="alert">
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span className="flex-1">{t(error)}</span>
        <button type="button" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}>
          <X className="h-4 w-4" />
        </button>
      </div>
    )
  }
  if (!row || !types) return <div className="flex justify-center p-2"><Spinner /></div>
  return (
    <ActivityForm
      open
      onClose={onClose}
      onSaved={onSaved}
      teamId={teamId}
      activityTypes={types}
      editActivity={row}
    />
  )
}
