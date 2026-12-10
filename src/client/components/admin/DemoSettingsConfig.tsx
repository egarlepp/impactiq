import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, CircleSlash, HardDrive, Info, Power, PowerOff, Presentation, Save } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Badge } from '../ui/badge.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { setDemosSettingsState } from '../../store/demos.js'
import { DEMOS_TRANSCRIPT_WARN_MB_MAX, type DemosSettings } from '../../../shared/demos.js'

// Admin → Integrations → Demo Settings (src/shared/demos.ts). One app-wide
// switch: off hides every Demos screen and the demo fields on Products for
// everyone, and keeps everything already saved.
export function DemoSettingsConfig() {
  const { t } = useTranslation()
  const [settings, setSettings] = useState<DemosSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [warnMb, setWarnMb] = useState('')
  const [warnSaved, setWarnSaved] = useState(false)

  useEffect(() => {
    let cancelled = false
    api.get<DemosSettings>('/api/admin/demos/settings').then((res) => {
      if (cancelled) return
      if (res.data) { setSettings(res.data); setWarnMb(String(res.data.transcriptWarnMb)) }
      else setError(res.error)
    })
    return () => { cancelled = true }
  }, [])

  async function toggle() {
    if (!settings) return
    if (settings.enabled && !window.confirm(t('admin.demo_settings.turn_off_confirm'))) return
    setBusy(true)
    setError(null)
    const res = await api.put<DemosSettings>('/api/admin/demos/settings', { enabled: !settings.enabled })
    setBusy(false)
    if (!res.data) { setError(res.error); return }
    setSettings(res.data)
    setDemosSettingsState(res.data)
  }

  const warnValue = Number(warnMb)
  const warnValid = Number.isInteger(warnValue) && warnValue >= 1 && warnValue <= DEMOS_TRANSCRIPT_WARN_MB_MAX

  // v1.583.0: App Health warns once kept demo transcripts pass this size.
  async function saveWarn() {
    if (!warnValid) return
    setBusy(true)
    setError(null)
    const res = await api.put<DemosSettings>('/api/admin/demos/settings', { transcriptWarnMb: warnValue })
    setBusy(false)
    if (!res.data) { setError(res.error); return }
    setSettings(res.data)
    setDemosSettingsState(res.data)
    setWarnSaved(true)
  }

  if (!settings && !error) return <div className="flex justify-center p-6"><Spinner /></div>

  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <Presentation className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_settings.title')}</h2>
      </div>
      <p className="mb-3 max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('admin.demo_settings.description')}</p>

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(error, { defaultValue: error })}</span>
        </div>
      )}

      {settings && (
        <div className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-900">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{t('admin.demo_settings.switch_label')}</p>
              <p className="mt-0.5 max-w-prose text-xs text-gray-500 dark:text-gray-400">
                {settings.enabled ? t('admin.demo_settings.switch_hint_on') : t('admin.demo_settings.switch_hint_off')}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Badge variant={settings.enabled ? 'success' : 'secondary'} className="inline-flex items-center gap-1">
                {settings.enabled ? <CheckCircle2 className="h-3 w-3" /> : <CircleSlash className="h-3 w-3" />}
                {settings.enabled ? t('admin.demo_settings.on') : t('admin.demo_settings.off')}
              </Badge>
              <Button size="sm" variant="outline" onClick={() => { void toggle() }} disabled={busy}>
                {busy ? <Spinner className="mr-1 h-3.5 w-3.5" /> : settings.enabled ? <PowerOff className="mr-1 h-3.5 w-3.5" /> : <Power className="mr-1 h-3.5 w-3.5" />}
                {settings.enabled ? t('admin.demo_settings.turn_off') : t('admin.demo_settings.turn_on')}
              </Button>
            </div>
          </div>
          <div className="border-t border-gray-200 pt-3 dark:border-gray-700">
            <label htmlFor="demo-transcript-warn" className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">
              <HardDrive className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('admin.demo_settings.transcript_warn_label')}
            </label>
            <p className="mt-0.5 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_settings.transcript_warn_hint')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Input
                id="demo-transcript-warn" type="number" min={1} max={DEMOS_TRANSCRIPT_WARN_MB_MAX} step={1} className="w-32" value={warnMb}
                aria-invalid={!warnValid} onChange={(e) => { setWarnMb(e.target.value); setWarnSaved(false) }}
              />
              <span className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_settings.transcript_warn_unit')}</span>
              <Button size="sm" variant="outline" disabled={busy || !warnValid || warnValue === settings.transcriptWarnMb} onClick={() => { void saveWarn() }}>
                <Save className="mr-1 h-3.5 w-3.5" />{t('common.save')}
              </Button>
              {warnSaved && <Badge variant="success" className="inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3" />{t('admin.demo_settings.saved')}</Badge>}
            </div>
          </div>
          <div className="flex items-start gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t('admin.demo_settings.building_note')}</span>
          </div>
        </div>
      )}
    </section>
  )
}
