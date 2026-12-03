import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, Headphones, Info } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Badge } from '../ui/badge.js'
import { Label } from '../ui/label.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { CollapsibleCard } from './CollapsibleCard.js'
import { GongConnectionCard } from './GongConnectionCard.js'
import { GranolaConnectionCard } from './GranolaConnectionCard.js'
import { KaiaConnectionCard } from './KaiaConnectionCard.js'
import { TeamsTranscriptsCard } from './TeamsTranscriptsCard.js'
import { setTranscriptProviderState } from '../../store/transcriptProvider.js'
import {
  TRANSCRIPT_PROVIDER_IDS, isTranscriptProviderId, transcriptProviderName, type TranscriptProviderId, type TranscriptProviderState,
} from '../../../shared/transcriptProvider.js'

// Admin → Integrations → Call Transcripts: which provider the install reads
// call recordings and transcripts from, one at a time, and that provider's
// own connection card. App Admin only.
export function CallTranscriptsCard() {
  const { t } = useTranslation()
  const [state, setState] = useState<TranscriptProviderState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // A Gong OAuth round trip lands back here with ?gongConnect=: open the card.
  const [openAtStart] = useState(() => new URLSearchParams(window.location.search).has('gongConnect'))

  const load = () => api.get<TranscriptProviderState>('/api/admin/integrations/transcripts').then((res) => {
    if (res.error) setError(t(res.error))
    else if (res.data) setState(res.data)
  })

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function choose(provider: TranscriptProviderId) {
    setSaving(true)
    setError(null)
    const res = await api.put<TranscriptProviderState>('/api/admin/integrations/transcripts', { provider })
    setSaving(false)
    if (res.error || !res.data) { setError(t(res.error ?? 'errors.network')); return }
    setState(res.data)
    setTranscriptProviderState(res.data.provider)
  }

  const active = state?.provider ?? null
  const configured = !!(state && active && state.configured[active])
  const badges = state && active && (
    <>
      <Badge variant="secondary" className="inline-flex items-center gap-1">
        <Headphones className="h-3 w-3" />
        {transcriptProviderName(active)}
      </Badge>
      <Badge variant={configured ? 'success' : 'secondary'} className="inline-flex items-center gap-1">
        {configured ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
        {configured ? t('admin.integrations.configured') : t('admin.integrations.not_configured')}
      </Badge>
    </>
  )

  return (
    <CollapsibleCard
      icon={Headphones}
      title={t('admin.integrations.transcripts.title')}
      description={t('admin.integrations.transcripts.description')}
      badges={badges}
      defaultOpen={openAtStart}
    >
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {!state || !active ? (
        !error && <div className="flex justify-center py-2"><Spinner className="h-4 w-4" /></div>
      ) : (
        <>
          <div className="flex max-w-md flex-col gap-1">
            <Label htmlFor="transcript-provider">{t('admin.integrations.transcripts.provider_label')}</Label>
            <div className="flex items-center gap-2">
              <Select
                id="transcript-provider"
                value={active}
                disabled={saving}
                onChange={(e) => { if (isTranscriptProviderId(e.target.value)) void choose(e.target.value) }}
              >
                {TRANSCRIPT_PROVIDER_IDS.map((id) => (
                  <option key={id} value={id}>
                    {state.configured[id]
                      ? t('admin.integrations.transcripts.option_connected', { name: transcriptProviderName(id) })
                      : transcriptProviderName(id)}
                  </option>
                ))}
              </Select>
              {saving && <Spinner className="h-4 w-4" />}
            </div>
          </div>
          <p className="flex max-w-prose items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {t('admin.integrations.transcripts.switch_hint')}
          </p>
          {active === 'granola'
            ? <GranolaConnectionCard key="granola" onChange={() => { void load() }} />
            : active === 'teams'
              ? <TeamsTranscriptsCard key="teams" />
              : active === 'kaia'
                ? <KaiaConnectionCard key="kaia" onChange={() => { void load() }} />
                : <GongConnectionCard key="gong" />}
        </>
      )}
    </CollapsibleCard>
  )
}
