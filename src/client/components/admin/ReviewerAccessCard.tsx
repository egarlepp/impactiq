import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, CircleSlash, Globe, Save } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import type { ReviewerAccessSettings } from '../../../shared/reviewerPass.js'

// Admin → Sample Data → Demo Data: let the people on your website's reviewer
// list open the demo leader account from there (v1.609.0). The website signs a
// single-use pass; only its public key is kept here. Server:
// routes/admin/demoAccessLinks.ts, contract in docs/reviewer-access.md.

export function ReviewerAccessCard() {
  const { t } = useTranslation()
  const [saved, setSaved] = useState<ReviewerAccessSettings | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [publicKey, setPublicKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  function show(s: ReviewerAccessSettings) {
    setSaved(s)
    setEnabled(s.enabled)
    setPublicKey(s.publicKey ?? '')
  }

  useEffect(() => {
    let live = true
    void api.get<ReviewerAccessSettings>('/api/admin/demo-data/reviewer-access').then((res) => {
      if (!live) return
      if (res.data) show(res.data)
      else setError(res.error)
    })
    return () => { live = false }
  }, [])

  async function save() {
    setBusy(true); setError(null); setDone(false)
    const res = await api.put<ReviewerAccessSettings>('/api/admin/demo-data/reviewer-access', { enabled, publicKey })
    setBusy(false)
    if (res.error || !res.data) { setError(res.error); return }
    show(res.data)
    setDone(true)
  }

  const changed = saved !== null && (enabled !== saved.enabled || publicKey.trim() !== (saved.publicKey ?? ''))
  const StatusIcon = saved?.enabled ? CheckCircle2 : CircleSlash
  return (
    <div className="mt-3 rounded-md border border-violet-200 bg-violet-50/60 px-3 py-3 text-xs text-violet-950 dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-100">
      <p className="flex flex-wrap items-center gap-1.5 font-semibold">
        <Globe className="h-3.5 w-3.5" />{t('admin.reviewer_access.title')}
        {saved && (
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${saved.enabled ? 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300' : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'}`}>
            <StatusIcon className="h-3 w-3" aria-hidden="true" />
            {t(saved.enabled ? 'admin.reviewer_access.on' : 'admin.reviewer_access.off')}
          </span>
        )}
      </p>
      <p className="mt-1 text-violet-900/90 dark:text-violet-200/90">{t('admin.reviewer_access.intro')}</p>
      {saved === null && !error ? (
        <p className="mt-3"><Spinner className="h-3 w-3" /></p>
      ) : (
        <div className="mt-3 flex flex-col items-start gap-2">
          <label className="flex w-full flex-col gap-1">
            <span className="font-medium">{t('admin.reviewer_access.key_label')}</span>
            <textarea
              value={publicKey}
              rows={3}
              maxLength={2000}
              spellCheck={false}
              onChange={(e) => { setPublicKey(e.target.value); setDone(false) }}
              placeholder="-----BEGIN PUBLIC KEY-----"
              className="w-full max-w-xl rounded-md border border-gray-300 bg-white px-2 py-1 font-mono text-[11px] text-gray-900 placeholder:text-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500"
            />
            <span className="text-violet-900/80 dark:text-violet-200/80">{t('admin.reviewer_access.key_help')}</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={enabled} onChange={(e) => { setEnabled(e.target.checked); setDone(false) }} />
            <span>{t('admin.reviewer_access.enable')}</span>
          </label>
          <p className="text-violet-900/80 dark:text-violet-200/80">{t('admin.reviewer_access.off_note')}</p>
          <Button size="sm" onClick={() => void save()} disabled={busy || !changed}>
            {busy ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
            {t('admin.reviewer_access.save')}
          </Button>
        </div>
      )}
      {done && <p role="status" className="mt-2 text-green-700 dark:text-green-300">{t('admin.reviewer_access.saved')}</p>}
      {error && <p role="alert" className="mt-2 text-red-700 dark:text-red-300">{error}</p>}
    </div>
  )
}
