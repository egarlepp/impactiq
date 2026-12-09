import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api.js'
import { SingleSelect } from '../ui/single-select.js'
import { useDisplayCurrency } from '../../lib/displayCurrency.js'
import { Spinner } from '../ui/spinner.js'
import { TrendingUp, CalendarClock, CalendarRange, DollarSign, Workflow } from 'lucide-react'

type Basis = 'close' | 'created'
interface Period { won: number; lost: number }
interface Resp { cfq: Period; cfy: Period; pipeline: number; basis: Basis; snapshotAt: string | null; configured: boolean }

// Modern KPI-card matching the leader dashboards' ColorStatCard: tinted panel,
// rounded icon chip, oversized watermark glyph.
const CARD_COLORS = {
  emerald: { bg: 'bg-emerald-50 dark:bg-emerald-950/40', text: 'text-emerald-900 dark:text-emerald-100', iconBg: 'bg-emerald-100 dark:bg-emerald-900/60', iconFg: 'text-emerald-600 dark:text-emerald-300', watermark: 'text-emerald-200 dark:text-emerald-800/50' },
  violet: { bg: 'bg-violet-50 dark:bg-violet-950/40', text: 'text-violet-900 dark:text-violet-100', iconBg: 'bg-violet-100 dark:bg-violet-900/60', iconFg: 'text-violet-600 dark:text-violet-300', watermark: 'text-violet-200 dark:text-violet-800/50' },
  sky: { bg: 'bg-sky-50 dark:bg-sky-950/40', text: 'text-sky-900 dark:text-sky-100', iconBg: 'bg-sky-100 dark:bg-sky-900/60', iconFg: 'text-sky-600 dark:text-sky-300', watermark: 'text-sky-200 dark:text-sky-800/50' },
} as const

function ImpactCard({ label, value, sub, hint, Icon, color }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; hint: string
  Icon: React.ComponentType<{ className?: string }>; color: keyof typeof CARD_COLORS
}) {
  const c = CARD_COLORS[color]
  return (
    <div title={hint} className={`relative flex items-start gap-3 overflow-hidden rounded-xl border border-transparent p-4 ${c.bg}`}>
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${c.iconBg}`}>
        <Icon className={`h-5 w-5 ${c.iconFg}`} />
      </div>
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-semibold uppercase tracking-wide ${c.text}`}>{label}</p>
        <div className={`mt-1 text-xl font-bold leading-tight ${c.text}`}>{value}</div>
        {sub && <p className={`mt-0.5 text-[11px] opacity-80 ${c.text}`}>{sub}</p>}
      </div>
      <Icon className={`pointer-events-none absolute -right-2 -top-2 h-16 w-16 opacity-30 ${c.watermark}`} />
    </div>
  )
}

// The signed-in user's Impacted ACV and Influenced Pipeline (v1.574.0,
// src/shared/stageOutcomes.ts) over every opportunity they're attached to
// (Assigned SE or an Evaluation engineer role), deduplicated. Impacted ACV is
// Closed Won for the current fiscal quarter and year, with Closed Lost on a
// line below; Influenced Pipeline is every open deal. Cancelled and Duplicate
// deals count nowhere (Admin → Sales Stages).
// Backed by the local coverage snapshot, so it's one cheap request. The
// Close / Created toggle picks which opportunity date places a deal in the
// period. Values honor the user's "Show Costs In" currency (My Settings) via
// the surrounding DisplayCurrencyProvider. Hidden when the team hasn't
// configured attach-rate role fields.
export function AcvImpactTiles() {
  const { t } = useTranslation()
  const { fmt } = useDisplayCurrency()
  const [basis, setBasis] = useState<Basis>(() => {
    try { return localStorage.getItem('weekly.acvImpact.basis') === 'created' ? 'created' : 'close' } catch { return 'close' }
  })
  const [data, setData] = useState<Resp | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    try { localStorage.setItem('weekly.acvImpact.basis', basis) } catch { /* ignore */ }
  }, [basis])

  useEffect(() => {
    let live = true
    setLoading(true)
    api.get<Resp>(`/api/dashboards/my-acv-impact?basis=${basis}`)
      .then((res) => { if (live) setData(res.data ?? null) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [basis])

  // Team not configured for attach-rate roles → nothing to show.
  if (!loading && data && !data.configured) return null

  const snapshotLabel = data?.snapshotAt ? new Date(data.snapshotAt).toLocaleDateString() : null

  return (
    <div className="mt-3 space-y-2 px-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
          <TrendingUp className="h-3.5 w-3.5" />
          {t('weekly.acv_impact.title')}
        </h3>
        <SingleSelect
          label={t('weekly.acv_impact.basis_label', 'Period By')}
          labelIcon={CalendarClock}
          value={basis}
          onChange={(v) => setBasis(v as Basis)}
          options={[
            { value: 'close', label: t('weekly.acv_impact.basis_close', 'Close Date') },
            { value: 'created', label: t('weekly.acv_impact.basis_created', 'Created Date') },
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <ImpactCard
          color="emerald"
          Icon={CalendarRange}
          label={t('weekly.acv_impact.cfq')}
          hint={t('weekly.acv_impact.impacted_hint')}
          value={loading ? <Spinner className="h-4 w-4" /> : fmt(data?.cfq.won ?? 0)}
          sub={!loading && data && data.cfq.lost > 0 ? t('weekly.acv_impact.lost', { amount: fmt(data.cfq.lost) }) : undefined}
        />
        <ImpactCard
          color="violet"
          Icon={DollarSign}
          label={t('weekly.acv_impact.cfy')}
          hint={t('weekly.acv_impact.impacted_hint')}
          value={loading ? <Spinner className="h-4 w-4" /> : fmt(data?.cfy.won ?? 0)}
          sub={!loading && data && data.cfy.lost > 0 ? t('weekly.acv_impact.lost', { amount: fmt(data.cfy.lost) }) : undefined}
        />
      </div>
      <ImpactCard
        color="sky"
        Icon={Workflow}
        label={t('weekly.acv_impact.pipeline')}
        hint={t('weekly.acv_impact.pipeline_hint')}
        value={loading ? <Spinner className="h-4 w-4" /> : fmt(data?.pipeline ?? 0)}
      />
      {snapshotLabel && (
        <p className="text-[10px] text-gray-400 dark:text-gray-500">{t('weekly.acv_impact.as_of', 'As of {{date}}', { date: snapshotLabel })}</p>
      )}
    </div>
  )
}
