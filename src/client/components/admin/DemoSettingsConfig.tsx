import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle, BookOpen, CalendarPlus, CheckCircle2, CircleSlash, ClipboardCheck, GraduationCap, HardDrive, ListChecks,
  MonitorPlay, Notebook, Power, PowerOff, Presentation, Save, type LucideIcon,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { Badge } from '../ui/badge.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { setDemosSettingsState } from '../../store/demos.js'
import { THEME_ICON_CLASS } from '../leader/dashboardUi.js'
import { AdminCard } from './AdminCard.js'
import { DEMOS_TRANSCRIPT_WARN_MB_MAX, type DemosSettings } from '../../../shared/demos.js'

/** What turning Demos on gives people, in the order they meet it. The full manual is How to Use ImpactIQ. */
const CAN_DO: { key: string; icon: LucideIcon }[] = [
  { key: 'can_plan', icon: CalendarPlus },
  { key: 'can_prep', icon: ListChecks },
  { key: 'can_present', icon: MonitorPlay },
  { key: 'can_review', icon: ClipboardCheck },
  { key: 'can_coach', icon: GraduationCap },
  { key: 'can_library', icon: BookOpen },
  { key: 'can_playbooks', icon: Notebook },
]

// Admin → Integrations → Demo Feature (src/shared/demos.ts). One app-wide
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
    <div className="flex flex-col gap-4">
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(error, { defaultValue: error })}</span>
        </div>
      )}

      {settings && (
        <>
          <AdminCard
            icon={Presentation}
            title={t('admin.demo_settings.title')}
            description={t('admin.demo_settings.description')}
            actions={(
              <>
                <Badge variant={settings.enabled ? 'success' : 'secondary'} className="inline-flex items-center gap-1">
                  {settings.enabled ? <CheckCircle2 className="h-3 w-3" /> : <CircleSlash className="h-3 w-3" />}
                  {settings.enabled ? t('admin.demo_settings.on') : t('admin.demo_settings.off')}
                </Badge>
                <Button size="sm" variant="outline" onClick={() => { void toggle() }} disabled={busy}>
                  {busy ? <Spinner className="mr-1 h-3.5 w-3.5" /> : settings.enabled ? <PowerOff className="mr-1 h-3.5 w-3.5" /> : <Power className="mr-1 h-3.5 w-3.5" />}
                  {settings.enabled ? t('admin.demo_settings.turn_off') : t('admin.demo_settings.turn_on')}
                </Button>
              </>
            )}
          >
            <div>
              <h4 className="text-sm font-medium text-gray-900 dark:text-gray-100">{t('admin.demo_settings.can_title')}</h4>
              <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 lg:grid-cols-2">
                {CAN_DO.map(({ key, icon: Icon }) => (
                  <li key={key} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${THEME_ICON_CLASS}`} aria-hidden="true" />
                    <span>{t(`admin.demo_settings.${key}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="border-t border-gray-200 pt-3 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
              {settings.enabled ? t('admin.demo_settings.switch_hint_on') : t('admin.demo_settings.switch_hint_off')}
            </p>
          </AdminCard>

          <AdminCard icon={HardDrive} title={t('admin.demo_settings.transcripts_title')} description={t('admin.demo_settings.transcript_warn_hint')}>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="demo-transcript-warn" className="text-sm font-medium text-gray-900 dark:text-gray-100">{t('admin.demo_settings.transcript_warn_label')}</label>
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
          </AdminCard>
        </>
      )}
    </div>
  )
}
