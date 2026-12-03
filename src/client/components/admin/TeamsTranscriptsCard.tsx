import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CalendarSearch, CheckCircle2, CircleHelp, Link2, ListChecks, Users, Video, XCircle } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Badge } from '../ui/badge.js'
import { Spinner } from '../ui/spinner.js'
import { CollapsibleCard } from './CollapsibleCard.js'
import { TranscriptLeaderAccess } from './TranscriptLeaderAccess.js'
import { TEAMS_TRANSCRIPT_SCOPES, type TeamsTranscriptsSummary } from '../../../shared/teamsTranscripts.js'

// Admin → Integrations → Call Transcripts → Microsoft Teams. Teams has no
// key of its own: it reads through the Microsoft connection each person has
// for Outlook, so this card explains what a tenant admin and each person
// have to do, shows what was found, and holds automatic linking and the
// per-team "Leaders can read transcripts" switch. App Admin only.
export function TeamsTranscriptsCard() {
  const { t, i18n } = useTranslation()
  const [summary, setSummary] = useState<TeamsTranscriptsSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void api.get<TeamsTranscriptsSummary>('/api/admin/integrations/teams-transcripts').then((res) => {
      if (res.error) setError(t(res.error))
      else if (res.data) setSummary(res.data)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function setAutoLink(autoLink: boolean) {
    setBusy(true)
    setError(null)
    const res = await api.put<TeamsTranscriptsSummary>('/api/admin/integrations/teams-transcripts', { autoLink })
    setBusy(false)
    if (res.error || !res.data) { setError(t(res.error ?? 'errors.network')); return }
    setSummary(res.data)
  }

  const ready = !!summary?.microsoftConfigured
  const badges = (
    <Badge variant={ready ? 'success' : 'secondary'} className="inline-flex items-center gap-1">
      {ready ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
      {ready ? t('admin.integrations.configured') : t('admin.integrations.not_configured')}
    </Badge>
  )

  const access = !summary ? null : summary.myAccess === 'granted'
    ? { Icon: CheckCircle2, tone: 'text-green-600 dark:text-green-400', text: t('admin.integrations.teams_transcripts.access_granted') }
    : summary.myAccess === 'missing'
      ? { Icon: XCircle, tone: 'text-red-600 dark:text-red-400', text: t('admin.integrations.teams_transcripts.access_missing') }
      : summary.myAccess === 'not_connected'
        ? { Icon: AlertCircle, tone: 'text-amber-600 dark:text-amber-400', text: t('admin.integrations.teams_transcripts.access_not_connected') }
        : { Icon: CircleHelp, tone: 'text-gray-400 dark:text-gray-500', text: t('admin.integrations.teams_transcripts.access_unknown') }

  return (
    <CollapsibleCard
      icon={Video}
      title={t('admin.integrations.teams_transcripts.title')}
      description={t('admin.integrations.teams_transcripts.description')}
      badges={badges}
      defaultOpen
    >
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {!summary ? (
        !error && <div className="flex justify-center py-2"><Spinner className="h-4 w-4" /></div>
      ) : (
        <>
          <p className="max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.teams_transcripts.privacy_note')}</p>

          {!ready && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('admin.integrations.teams_transcripts.needs_microsoft')}</span>
            </div>
          )}

          <div className="flex flex-col gap-1.5 rounded-md border border-gray-100 px-3 py-2.5 dark:border-gray-800">
            <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
              <ListChecks className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              {t('admin.integrations.teams_transcripts.setup_title')}
            </p>
            <ol className="ml-4 flex list-decimal flex-col gap-1 text-xs text-gray-700 dark:text-gray-300">
              <li>{t('admin.integrations.teams_transcripts.setup_permissions', { permissions: TEAMS_TRANSCRIPT_SCOPES.join(', ') })}</li>
              <li>{t('admin.integrations.teams_transcripts.setup_reconnect')}</li>
              <li>{t('admin.integrations.teams_transcripts.setup_transcribe')}</li>
            </ol>
          </div>

          {ready && access && (
            <div className="flex flex-col gap-3 rounded-md border border-gray-100 px-3 py-2.5 dark:border-gray-800">
              <div className="flex flex-col gap-1.5">
                <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
                  <Users className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                  {t('admin.integrations.teams_transcripts.access_title')}
                </p>
                <p className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                  <access.Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${access.tone}`} />
                  {access.text}
                </p>
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  {t('admin.integrations.teams_transcripts.connected_users', { count: summary.connectedUsers })}
                </p>
              </div>

              <div className="flex flex-col gap-1.5 border-t border-gray-100 pt-2.5 dark:border-gray-800">
                <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
                  <CalendarSearch className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                  {t('admin.integrations.teams_transcripts.index_title')}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.teams_transcripts.index_hint')}</p>
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  {summary.lastIndexedAt
                    ? t('admin.integrations.teams_transcripts.index_summary', { count: summary.indexedTranscripts, when: new Date(summary.lastIndexedAt).toLocaleString(i18n.language) })
                    : t('admin.integrations.teams_transcripts.index_none')}
                </p>
              </div>

              <div className="flex flex-col gap-1.5 border-t border-gray-100 pt-2.5 dark:border-gray-800">
                <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
                  <Link2 className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                  {t('admin.integrations.gong.auto_link_title')}
                </p>
                <label className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5"
                    checked={summary.autoLink}
                    disabled={busy}
                    onChange={(e) => { void setAutoLink(e.target.checked) }}
                  />
                  {t('admin.integrations.gong.auto_link_label')}
                  {busy && <Spinner className="h-3 w-3" />}
                </label>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.teams_transcripts.auto_link_hint')}</p>
              </div>

              <div className="border-t border-gray-100 pt-2.5 dark:border-gray-800">
                <TranscriptLeaderAccess />
              </div>
            </div>
          )}
        </>
      )}
    </CollapsibleCard>
  )
}
