import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, AlertCircle, CalendarSearch, CheckCircle2, CircleHelp, Link2, NotebookPen, Save, Trash2, XCircle } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Badge } from '../ui/badge.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Label } from '../ui/label.js'
import { Spinner } from '../ui/spinner.js'
import { CollapsibleCard } from './CollapsibleCard.js'
import { TranscriptLeaderAccess } from './TranscriptLeaderAccess.js'
import type { GranolaConnectionSummary } from '../../../shared/granola.js'

// Admin → Integrations → Call Transcripts → Granola: the workspace's Granola
// API key, a check of what it can read, automatic linking, and the per-team
// "Leaders can read transcripts" switch. App Admin only.
export function GranolaConnectionCard({ onChange }: { onChange?: () => void }) {
  const { t, i18n } = useTranslation()
  const [summary, setSummary] = useState<GranolaConnectionSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'check' | 'remove' | 'link' | null>(null)
  const [apiKey, setApiKey] = useState('')

  useEffect(() => {
    void api.get<GranolaConnectionSummary>('/api/admin/integrations/granola').then((res) => {
      if (res.error) setError(t(res.error))
      else if (res.data) setSummary(res.data)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const when = (iso: string) => new Date(iso).toLocaleString(i18n.language)
  const configured = !!summary?.configured
  const check = summary?.lastCheck ?? null

  async function send(kind: 'save' | 'check' | 'link', call: Promise<{ data?: GranolaConnectionSummary | null; error?: string | null }>, done?: string) {
    setBusy(kind)
    setError(null)
    setNotice(null)
    const res = await call
    setBusy(null)
    if (res.error || !res.data) { setError(t(res.error ?? 'errors.network')); return }
    setSummary(res.data)
    if (done) setNotice(done)
    onChange?.()
  }

  const save = () => send('save', api.put<GranolaConnectionSummary>('/api/admin/integrations/granola', { apiKey: apiKey.trim() }), t('admin.integrations.granola.saved'))
    .then(() => setApiKey(''))
  const runCheck = () => send('check', api.post<GranolaConnectionSummary>('/api/admin/integrations/granola/test', {}))
  const setAutoLink = (autoLink: boolean) => send('link', api.put<GranolaConnectionSummary>('/api/admin/integrations/granola', { autoLink }))

  async function remove() {
    if (!window.confirm(t('admin.integrations.granola.remove_confirm'))) return
    setBusy('remove')
    setError(null)
    setNotice(null)
    const res = await api.delete<GranolaConnectionSummary>('/api/admin/integrations/granola')
    setBusy(null)
    if (res.error || !res.data) { setError(t(res.error ?? 'errors.network')); return }
    setSummary(res.data)
    onChange?.()
  }

  const badges = (
    <Badge variant={configured ? 'success' : 'secondary'} className="inline-flex items-center gap-1">
      {configured ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
      {configured ? t('admin.integrations.configured') : t('admin.integrations.not_configured')}
    </Badge>
  )

  const transcriptLine = !check ? null : check.transcripts === true
    ? { Icon: CheckCircle2, tone: 'text-green-600 dark:text-green-400', text: t('admin.integrations.granola.transcripts_ok') }
    : check.transcripts === false
      ? { Icon: XCircle, tone: 'text-red-600 dark:text-red-400', text: t('admin.integrations.granola.transcripts_off') }
      : { Icon: CircleHelp, tone: 'text-gray-400 dark:text-gray-500', text: t('admin.integrations.granola.transcripts_unknown') }

  return (
    <CollapsibleCard
      icon={NotebookPen}
      title={t('admin.integrations.granola.title')}
      description={t('admin.integrations.granola.description')}
      badges={badges}
      defaultOpen
    >
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800 dark:border-green-800 dark:bg-green-950/40 dark:text-green-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {!summary && !error ? (
        <div className="flex justify-center py-2"><Spinner className="h-4 w-4" /></div>
      ) : (
        <>
          <p className="max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.granola.privacy_note')}</p>

          <div className="flex max-w-md flex-col gap-1">
            <Label htmlFor="granola-api-key">{t('admin.integrations.granola.key_label')}</Label>
            <Input
              id="granola-api-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              placeholder={summary?.keyHint ? t('admin.integrations.gong.on_file', { hint: summary.keyHint }) : ''}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.granola.key_hint')}</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { void save() }} disabled={apiKey.trim().length < 8 || busy !== null}>
              {busy === 'save' ? <Spinner className="mr-1 h-3.5 w-3.5" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {t('common.save')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => { void runCheck() }} disabled={!configured || busy !== null}>
              {busy === 'check' ? <Spinner className="mr-1 h-3.5 w-3.5" /> : <Activity className="mr-1 h-3.5 w-3.5" />}
              {t('admin.integrations.gong.check')}
            </Button>
            {configured && (
              <Button size="sm" variant="outline" onClick={() => { void remove() }} disabled={busy !== null}>
                {busy === 'remove' ? <Spinner className="mr-1 h-3.5 w-3.5" /> : <Trash2 className="mr-1 h-3.5 w-3.5" />}
                {t('admin.integrations.gong.remove')}
              </Button>
            )}
          </div>

          {configured && summary && (
            <div className="flex flex-col gap-3 rounded-md border border-gray-100 px-3 py-2.5 dark:border-gray-800">
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{t('admin.integrations.gong.check_title')}</p>
                {!check || !transcriptLine ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.gong.check_none')}</p>
                ) : (
                  <>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.gong.checked_at', { when: when(check.checkedAt) })}</p>
                    <p className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
                      {t('admin.integrations.granola.notes_ok')}
                    </p>
                    <p className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                      <transcriptLine.Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${transcriptLine.tone}`} />
                      {transcriptLine.text}
                    </p>
                  </>
                )}
              </div>

              <div className="flex flex-col gap-1.5 border-t border-gray-100 pt-2.5 dark:border-gray-800">
                <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
                  <CalendarSearch className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                  {t('admin.integrations.granola.index_title')}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.granola.index_hint')}</p>
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  {summary.lastIndexedAt
                    ? t('admin.integrations.granola.index_summary', { count: summary.indexedNotes, when: when(summary.lastIndexedAt) })
                    : t('admin.integrations.granola.index_none')}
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
                    disabled={busy !== null}
                    onChange={(e) => { void setAutoLink(e.target.checked) }}
                  />
                  {t('admin.integrations.gong.auto_link_label')}
                  {busy === 'link' && <Spinner className="h-3 w-3" />}
                </label>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.gong.auto_link_hint')}</p>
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
