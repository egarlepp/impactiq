import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Eye } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Spinner } from '../ui/spinner.js'
import type { GongTeamTranscriptAccess } from '../../../shared/gong.js'

// Per-team "Leaders can read transcripts", the same switch whichever call
// transcript provider is active (teams.transcripts_leader_access).
export function TranscriptLeaderAccess() {
  const { t } = useTranslation()
  const [teams, setTeams] = useState<GongTeamTranscriptAccess[] | null>(null)
  const [savingTeam, setSavingTeam] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void api.get<GongTeamTranscriptAccess[]>('/api/admin/integrations/gong/transcript-access').then((res) => {
      if (cancelled) return
      if (res.error) setError(t(res.error))
      else setTeams(res.data ?? [])
    })
    return () => { cancelled = true }
  }, [t])

  async function setLeaderAccess(teamId: string, leadersCanRead: boolean) {
    setSavingTeam(teamId)
    setError(null)
    const res = await api.put<GongTeamTranscriptAccess>(`/api/admin/integrations/gong/transcript-access/${teamId}`, { leadersCanRead })
    setSavingTeam(null)
    if (res.error || !res.data) { setError(t(res.error ?? 'errors.network')); return }
    const updated = res.data
    setTeams((rows) => (rows ? rows.map((r) => (r.teamId === updated.teamId ? updated : r)) : rows))
  }

  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
        <Eye className="h-4 w-4 text-gray-500 dark:text-gray-400" />
        {t('admin.integrations.gong.access_title')}
      </p>
      <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.gong.access_hint')}</p>
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {teams === null ? (
        <Spinner className="h-4 w-4" />
      ) : teams.length === 0 ? (
        <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.gong.access_no_teams')}</p>
      ) : (
        <ul className="grid gap-1 sm:grid-cols-2">
          {teams.map((team) => (
            <li key={team.teamId}>
              <label className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5"
                  checked={team.leadersCanRead}
                  disabled={savingTeam !== null}
                  onChange={(e) => { void setLeaderAccess(team.teamId, e.target.checked) }}
                />
                {team.name}
                {savingTeam === team.teamId && <Spinner className="h-3 w-3" />}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
