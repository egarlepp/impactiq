import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, AlertCircle, CalendarSearch, CheckCircle2, CircleHelp, FolderArchive, Link2, Save, Trash2 } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Badge } from '../ui/badge.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Label } from '../ui/label.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { CollapsibleCard } from './CollapsibleCard.js'
import { TranscriptLeaderAccess } from './TranscriptLeaderAccess.js'
import {
  KAIA_AZURE_ACCOUNT_RX, KAIA_AZURE_CONTAINER_RX, KAIA_S3_ACCESS_KEY_ID_RX, KAIA_S3_BUCKET_RX, KAIA_S3_REGION_RX, KAIA_SECRET_MIN,
  KAIA_STORAGE_KINDS, isKaiaStorageKind, type KaiaConnectionSummary, type KaiaStorage, type KaiaStorageKind,
} from '../../../shared/kaia.js'

interface Form {
  kind: KaiaStorageKind
  bucket: string
  region: string
  accessKeyId: string
  account: string
  container: string
  prefix: string
}

const EMPTY: Form = { kind: 's3', bucket: '', region: '', accessKeyId: '', account: '', container: '', prefix: '' }

function formOf(storage: KaiaStorage | null): Form {
  if (!storage) return EMPTY
  return storage.kind === 's3'
    ? { ...EMPTY, kind: 's3', bucket: storage.bucket, region: storage.region, accessKeyId: storage.accessKeyId, prefix: storage.prefix }
    : { ...EMPTY, kind: 'azure_blob', account: storage.account, container: storage.container, prefix: storage.prefix }
}

function storageOf(f: Form): KaiaStorage | null {
  if (f.kind === 's3') {
    const s = { kind: 's3' as const, bucket: f.bucket.trim(), region: f.region.trim(), accessKeyId: f.accessKeyId.trim(), prefix: f.prefix.trim() }
    return KAIA_S3_BUCKET_RX.test(s.bucket) && KAIA_S3_REGION_RX.test(s.region) && KAIA_S3_ACCESS_KEY_ID_RX.test(s.accessKeyId) ? s : null
  }
  const s = { kind: 'azure_blob' as const, account: f.account.trim(), container: f.container.trim(), prefix: f.prefix.trim() }
  return KAIA_AZURE_ACCOUNT_RX.test(s.account) && KAIA_AZURE_CONTAINER_RX.test(s.container) ? s : null
}

// Admin → Integrations → Call Transcripts → Kaia: where Kaia's Daily Export
// is written (an S3 bucket or an Azure Blob container), a check that the
// folder can be listed, automatic linking, and the per-team "Leaders can
// read transcripts" switch. App Admin only.
export function KaiaConnectionCard({ onChange }: { onChange?: () => void }) {
  const { t, i18n } = useTranslation()
  const [summary, setSummary] = useState<KaiaConnectionSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'check' | 'remove' | 'link' | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [secret, setSecret] = useState('')

  useEffect(() => {
    void api.get<KaiaConnectionSummary>('/api/admin/integrations/kaia').then((res) => {
      if (res.error) setError(t(res.error))
      else if (res.data) { setSummary(res.data); setForm(formOf(res.data.storage)) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const when = (iso: string) => new Date(iso).toLocaleString(i18n.language)
  const configured = !!summary?.configured
  const check = summary?.lastCheck ?? null
  const storage = storageOf(form)
  const sameKind = summary?.storage?.kind === form.kind
  // A saved secret belongs to the kind of storage it was saved with.
  const secretNeeded = !configured || !sameKind
  const canSave = storage !== null && (secret.trim().length >= KAIA_SECRET_MIN || (!secretNeeded && secret.trim() === ''))
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }))

  async function send(kind: 'save' | 'check' | 'link', call: Promise<{ data?: KaiaConnectionSummary | null; error?: string | null }>, done?: string): Promise<boolean> {
    setBusy(kind)
    setError(null)
    setNotice(null)
    const res = await call
    setBusy(null)
    if (res.error || !res.data) { setError(t(res.error ?? 'errors.network')); return false }
    setSummary(res.data)
    setForm(formOf(res.data.storage))
    if (done) setNotice(done)
    onChange?.()
    return true
  }

  async function save() {
    if (!storage) return
    const body = secret.trim() === '' ? { storage } : { storage, secret: secret.trim() }
    if (await send('save', api.put<KaiaConnectionSummary>('/api/admin/integrations/kaia', body), t('admin.integrations.kaia.saved'))) setSecret('')
  }
  const runCheck = () => send('check', api.post<KaiaConnectionSummary>('/api/admin/integrations/kaia/test', {}))
  const setAutoLink = (autoLink: boolean) => send('link', api.put<KaiaConnectionSummary>('/api/admin/integrations/kaia', { autoLink }))

  async function remove() {
    if (!window.confirm(t('admin.integrations.kaia.remove_confirm'))) return
    setBusy('remove')
    setError(null)
    setNotice(null)
    const res = await api.delete<KaiaConnectionSummary>('/api/admin/integrations/kaia')
    setBusy(null)
    if (res.error || !res.data) { setError(t(res.error ?? 'errors.network')); return }
    setSummary(res.data)
    setForm(EMPTY)
    setSecret('')
    onChange?.()
  }

  const badges = (
    <Badge variant={configured ? 'success' : 'secondary'} className="inline-flex items-center gap-1">
      {configured ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
      {configured ? t('admin.integrations.configured') : t('admin.integrations.not_configured')}
    </Badge>
  )

  const field = (id: string, label: string, value: string, onValue: (v: string) => void, hint?: string) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} autoComplete="off" spellCheck={false} value={value} onChange={(e) => onValue(e.target.value)} />
      {hint && <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  )

  return (
    <CollapsibleCard
      icon={FolderArchive}
      title={t('admin.integrations.kaia.title')}
      description={t('admin.integrations.kaia.description')}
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
          <p className="max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.kaia.how_note')}</p>
          <p className="max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.kaia.privacy_note')}</p>

          <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="kaia-storage-kind">{t('admin.integrations.kaia.kind_label')}</Label>
              <Select
                id="kaia-storage-kind"
                value={form.kind}
                onChange={(e) => { if (isKaiaStorageKind(e.target.value)) set({ kind: e.target.value }) }}
              >
                {KAIA_STORAGE_KINDS.map((k) => <option key={k} value={k}>{t(`admin.integrations.kaia.kind.${k}`)}</option>)}
              </Select>
            </div>
            {field('kaia-prefix', t('admin.integrations.kaia.prefix_label'), form.prefix, (v) => set({ prefix: v }), t('admin.integrations.kaia.prefix_hint'))}
            {form.kind === 's3' ? (
              <>
                {field('kaia-bucket', t('admin.integrations.kaia.bucket_label'), form.bucket, (v) => set({ bucket: v }))}
                {field('kaia-region', t('admin.integrations.kaia.region_label'), form.region, (v) => set({ region: v }), t('admin.integrations.kaia.region_hint'))}
                {field('kaia-access-key-id', t('admin.integrations.kaia.access_key_id_label'), form.accessKeyId, (v) => set({ accessKeyId: v }))}
              </>
            ) : (
              <>
                {field('kaia-account', t('admin.integrations.kaia.account_label'), form.account, (v) => set({ account: v }))}
                {field('kaia-container', t('admin.integrations.kaia.container_label'), form.container, (v) => set({ container: v }))}
              </>
            )}
            <div className="flex flex-col gap-1">
              <Label htmlFor="kaia-secret">{t(form.kind === 's3' ? 'admin.integrations.kaia.secret_key_label' : 'admin.integrations.kaia.sas_label')}</Label>
              <Input
                id="kaia-secret"
                type="password"
                autoComplete="off"
                value={secret}
                placeholder={summary?.secretHint && sameKind ? t('admin.integrations.gong.on_file', { hint: summary.secretHint }) : ''}
                onChange={(e) => setSecret(e.target.value)}
              />
            </div>
          </div>
          <p className="max-w-prose text-xs text-gray-500 dark:text-gray-400">
            {t(form.kind === 's3' ? 'admin.integrations.kaia.s3_hint' : 'admin.integrations.kaia.azure_hint')}
          </p>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { void save() }} disabled={!canSave || busy !== null}>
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
                {!check ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.gong.check_none')}</p>
                ) : (
                  <>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.gong.checked_at', { when: when(check.checkedAt) })}</p>
                    <p className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
                      {t('admin.integrations.kaia.folder_ok')}
                    </p>
                    <p className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                      {check.recordings
                        ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
                        : <CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />}
                      {t(check.recordings ? 'admin.integrations.kaia.recordings_found' : 'admin.integrations.kaia.recordings_none')}
                    </p>
                  </>
                )}
              </div>

              <div className="flex flex-col gap-1.5 border-t border-gray-100 pt-2.5 dark:border-gray-800">
                <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
                  <CalendarSearch className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                  {t('admin.integrations.kaia.index_title')}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.kaia.index_hint')}</p>
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  {summary.lastIndexedAt
                    ? t('admin.integrations.kaia.index_summary', { count: summary.indexedRecordings, when: when(summary.lastIndexedAt) })
                    : t('admin.integrations.kaia.index_none')}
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
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.integrations.kaia.auto_link_hint')}</p>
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
