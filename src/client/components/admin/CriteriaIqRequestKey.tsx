import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, CircleSlash, Save, Send, Trash2 } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Badge } from '../ui/badge.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Label } from '../ui/label.js'
import { Spinner } from '../ui/spinner.js'

export interface CriteriaIqProjectRequestsSummary {
  enabled: boolean
  keyHint: string | null
}

// Admin → Integrations → CriteriaIQ connection → Project requests from demos
// (v1.514.0). A second CriteriaIQ key, made there with the "Evaluation requests
// only" access: CriteriaIQ has no access level that both reads projects and
// files requests, so the connection's own key cannot do it. Saving the key
// turns the request card on for a demo's owner (Demos → Review).
export function CriteriaIqRequestKey({ summary, onChange }: { summary: CriteriaIqProjectRequestsSummary; onChange: (next: CriteriaIqProjectRequestsSummary) => void }) {
  const { t } = useTranslation()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy('save'); setError(null)
    const res = await api.put<{ projectRequests: CriteriaIqProjectRequestsSummary }>('/api/admin/integrations/criteriaiq/request-key', { apiKey: key.trim() })
    setBusy(null)
    if (res.error || !res.data) { setError(res.error ?? 'errors.network'); return }
    setKey('')
    onChange(res.data.projectRequests)
  }

  async function remove() {
    if (!window.confirm(t('admin.integrations.criteriaiq.project_requests.remove_confirm'))) return
    setBusy('remove'); setError(null)
    const res = await api.delete<{ projectRequests: CriteriaIqProjectRequestsSummary }>('/api/admin/integrations/criteriaiq/request-key')
    setBusy(null)
    if (res.error || !res.data) { setError(res.error ?? 'errors.network'); return }
    onChange(res.data.projectRequests)
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border border-gray-100 px-3 py-2.5 dark:border-gray-800">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
            <Send className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
            {t('admin.integrations.criteriaiq.project_requests.title')}
          </p>
          <p className="mt-0.5 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.criteriaiq.project_requests.description')}</p>
        </div>
        <Badge variant={summary.enabled ? 'success' : 'secondary'} className="inline-flex shrink-0 items-center gap-1">
          {summary.enabled ? <CheckCircle2 className="h-3 w-3" /> : <CircleSlash className="h-3 w-3" />}
          {summary.enabled ? t('admin.integrations.crm_features.on') : t('admin.integrations.crm_features.off')}
        </Badge>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <Label htmlFor="criteriaiq-request-key">{t('admin.integrations.criteriaiq.project_requests.key_label')}</Label>
        <Input
          id="criteriaiq-request-key" type="password" autoComplete="off" value={key} className="max-w-md"
          placeholder={summary.keyHint ? t('admin.integrations.criteriaiq.key_on_file', { hint: summary.keyHint }) : t('admin.integrations.criteriaiq.key_placeholder')}
          onChange={(e) => setKey(e.target.value)}
        />
        <p className="max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.criteriaiq.project_requests.key_hint')}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => { void save() }} disabled={busy !== null || key.trim().length < 8}>
          {busy === 'save' ? <Spinner className="mr-1 h-3.5 w-3.5" /> : <Save className="mr-1 h-3.5 w-3.5" />}
          {t('admin.integrations.criteriaiq.project_requests.save')}
        </Button>
        {summary.enabled && (
          <Button size="sm" variant="outline" onClick={() => { void remove() }} disabled={busy !== null}>
            {busy === 'remove' ? <Spinner className="mr-1 h-3.5 w-3.5" /> : <Trash2 className="mr-1 h-3.5 w-3.5" />}
            {t('admin.integrations.criteriaiq.project_requests.remove')}
          </Button>
        )}
      </div>
    </div>
  )
}
