import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, CircleHelp, Crosshair, FlaskConical, Info, RefreshCw, Sparkles } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import { demoBriefLanguage, type DemoBrief, type DemoBriefView } from '../../../shared/demoBrief.js'
import { CARD, ERROR_BOX, INFO_PILL, MUTED_PILL, formatDemoTime } from './demoUi.js'
import { BODY, LABEL, SECTION_TITLE } from './DemoTabs.js'

// The prep brief on a demo's Overview (v1.513.0, src/shared/demoBrief.ts). The
// owner alone sees it. Writing one is one AI request, made only on the click;
// the brief is kept on the demo, so opening the demo again asks for nothing.

const NOTICE = 'flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'

type Icon = typeof Sparkles

function Lines({ icon: IconC, tone, title, lines }: { icon: Icon; tone: string; title: string; lines: string[] }) {
  if (lines.length === 0) return null
  return (
    <div>
      <h4 className={`${LABEL} mb-1 flex items-center gap-1.5`}><IconC className={`h-3.5 w-3.5 ${tone}`} />{title}</h4>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {lines.map((l, i) => <li key={i} className={`${BODY} break-words`}>{l}</li>)}
      </ul>
    </div>
  )
}

export function DemoBriefCard({ demo }: { demo: DemoDetail }) {
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<DemoBriefView | null>(null)
  const [brief, setBrief] = useState<DemoBrief | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const url = `/api/demos/${encodeURIComponent(demo.id)}/brief`

  // The view depends on the demo's state (products, run ended), so it is read again when those change.
  useEffect(() => {
    setView(null)
    setBrief(null)
    setError(null)
    if (!demo.isOwner) return
    let cancelled = false
    void api.get<DemoBriefView>(url).then((res) => {
      if (cancelled || !res.data) return
      setView(res.data)
      setBrief(res.data.brief)
    })
    return () => { cancelled = true }
  }, [url, demo.isOwner, demo.updatedAt, demo.runEndedAt])

  async function write() {
    setBusy(true)
    setError(null)
    const res = await api.post<DemoBrief>(url, { language: demoBriefLanguage(i18n.language) })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    setBrief(res.data)
  }

  if (!view?.visible) return null
  const blocked = view.blockedReason && view.blockedReason !== 'not_owner' ? view.blockedReason : null
  // A demo that is over with no brief has nothing to show here.
  if (!brief && blocked === 'closed') return null
  // Demo Data seeds a brief on some sample demos; it was not written by AI and is not said to be.
  const sample = blocked === 'demo_data'

  return (
    <section className={CARD}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className={`${SECTION_TITLE} mb-0`}><Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />{t('demos.brief.title')}</h3>
        {brief && (sample
          ? <span className={MUTED_PILL}><FlaskConical className="h-3 w-3" />{t('demos.brief.sample')}</span>
          : <span className={INFO_PILL}><Sparkles className="h-3 w-3" />{t('demos.brief.written', { when: formatDemoTime(brief.writtenAt, i18n.language) })}</span>)}
      </div>

      {brief ? (
        <div className="flex flex-col gap-3">
          {brief.planChanged && (
            <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{t('demos.brief.plan_changed')}</span>
            </p>
          )}
          <p className={`${BODY} whitespace-pre-line break-words`}>{brief.summary}</p>
          <Lines icon={Crosshair} tone="text-indigo-600 dark:text-indigo-400" title={t('demos.brief.focus')} lines={brief.focus} />
          <Lines icon={AlertTriangle} tone="text-amber-600 dark:text-amber-400" title={t('demos.brief.watch')} lines={brief.watch} />
          <Lines icon={CircleHelp} tone="text-emerald-600 dark:text-emerald-400" title={t('demos.brief.questions')} lines={brief.questions} />
          {!sample && <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('demos.brief.check')}</p>}
        </div>
      ) : (
        <p className="text-sm text-gray-600 dark:text-gray-300">{t('demos.brief.empty')}</p>
      )}

      {blocked && blocked !== 'closed' && (
        <div className={`${NOTICE} mt-3`}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(`demos.brief.blocked.${blocked}`)}</span></div>
      )}
      {error && <div className={`${ERROR_BOX} mt-3`} role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error)}</span></div>}

      {view.canWrite && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" variant={brief ? 'outline' : 'default'} disabled={busy} onClick={() => void write()}>
            {busy ? <Spinner className="h-3.5 w-3.5" /> : brief ? <RefreshCw className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
            {t(busy ? 'demos.brief.writing' : brief ? 'demos.brief.again' : 'demos.brief.write')}
          </Button>
          <span className="text-xs text-gray-500 dark:text-gray-400">{t('demos.brief.hint')}</span>
        </div>
      )}
    </section>
  )
}
