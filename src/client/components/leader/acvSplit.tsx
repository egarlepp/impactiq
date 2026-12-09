import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { TrendingUp, Trophy, XCircle } from 'lucide-react'
import { addToAcvSplit, emptyAcvSplit, type AcvSplit, type StageOutcome } from '../../../shared/stageOutcomes.js'

// Shared pieces for every dashboard that shows a Total ACV: the total is split
// into Influenced Pipeline (open deals), Impacted ACV (Closed Won) and Closed
// Lost, per Admin → Sales Stages. Cancelled and Duplicate deals are already
// left out by the server.

/** The KpiCard `sub` line and `title` hint for a Total ACV card. */
export function acvSplitKpi(
  t: TFunction,
  split: AcvSplit | null | undefined,
  fmt: (n: number) => string,
): { sub?: string; title: string } {
  const title = t('leader.kpi.acv_split_hint')
  if (!split) return { title }
  return {
    sub: t('leader.kpi.acv_split_sub', { pipeline: fmt(split.pipeline), won: fmt(split.won), lost: fmt(split.lost) }),
    title,
  }
}

/** Sums per-deal rows into a split; a row with no outcome counts as open pipeline. */
export function acvSplitFromRows<T>(rows: readonly T[], outcome: (r: T) => StageOutcome | null | undefined, acv: (r: T) => number): AcvSplit {
  const split = emptyAcvSplit()
  for (const r of rows) addToAcvSplit(split, outcome(r) ?? 'pipeline', acv(r))
  return split
}

const PILL: Record<'pipeline' | 'won' | 'lost', { Icon: typeof TrendingUp; cls: string }> = {
  pipeline: { Icon: TrendingUp, cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' },
  won: { Icon: Trophy, cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' },
  lost: { Icon: XCircle, cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' },
}

/** A small pill naming what a deal's ACV counts as. Nothing for Cancelled / Duplicate. */
export function AcvOutcomePill({ outcome }: { outcome: StageOutcome | null | undefined }) {
  const { t } = useTranslation()
  if (outcome !== 'pipeline' && outcome !== 'won' && outcome !== 'lost') return null
  const { Icon, cls } = PILL[outcome]
  return (
    <span className={`ml-2 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${cls}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {t(`leader.kpi.acv_outcome.${outcome}`)}
    </span>
  )
}
