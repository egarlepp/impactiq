import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Ban, Copy, Info, Milestone, RotateCcw, Save, Sparkles, Trophy, TrendingUp, XCircle, CloudOff } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { setStageOutcomeMap } from '../../store/stageOutcomes.js'
import { STAGE_OUTCOMES, stageOutcomeMapOf, type StageOutcome } from '../../../shared/stageOutcomes.js'

interface StageRow {
  stage: string
  group: string | null
  crmDefault: StageOutcome | null
  outcome: StageOutcome
  saved: boolean
  inCrm: boolean
}

interface StagesList {
  crm: 'salesforce' | 'hubspot' | null
  live: boolean
  stages: StageRow[]
}

const OUTCOME_ICON: Record<StageOutcome, typeof TrendingUp> = {
  pipeline: TrendingUp,
  won: Trophy,
  lost: XCircle,
  cancelled: Ban,
  duplicate: Copy,
}

const OUTCOME_TONE: Record<StageOutcome, string> = {
  pipeline: 'text-sky-600 dark:text-sky-400',
  won: 'text-emerald-600 dark:text-emerald-400',
  lost: 'text-rose-600 dark:text-rose-400',
  cancelled: 'text-gray-500 dark:text-gray-400',
  duplicate: 'text-gray-500 dark:text-gray-400',
}

// Admin → Activities and Rules → Sales Stages (src/shared/stageOutcomes.ts).
// Lists the active CRM's sales stages and lets an App Admin say what each one
// counts as: Influenced Pipeline, Impacted ACV (Closed Won), Closed Lost, or
// Cancelled / Duplicate, which count nowhere. A stage nobody has set follows
// the CRM's own closed / won flags.
export function SalesStagesConfig() {
  const { t } = useTranslation()
  const [list, setList] = useState<StagesList | null>(null)
  const [draft, setDraft] = useState<Record<string, StageOutcome>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  function load(next: StagesList) {
    setList(next)
    setDraft(Object.fromEntries(next.stages.map((s) => [s.stage, s.outcome])))
  }

  useEffect(() => {
    let cancelled = false
    api.get<StagesList>('/api/admin/sales-stages').then((res) => {
      if (cancelled) return
      if (res.data) load(res.data)
      else setError(res.error)
    })
    return () => { cancelled = true }
  }, [])

  const dirty = useMemo(() => !!list && list.stages.some((s) => !s.saved || draft[s.stage] !== s.outcome), [list, draft])
  const unsaved = list?.stages.filter((s) => !s.saved).length ?? 0
  const showGroup = !!list?.stages.some((s) => s.group)

  async function save() {
    if (!list) return
    setBusy(true)
    setError(null)
    setNotice(null)
    const stages = list.stages.map((s) => ({ stage: s.stage, outcome: draft[s.stage] ?? s.outcome }))
    const res = await api.put<StagesList>('/api/admin/sales-stages', { stages })
    setBusy(false)
    if (!res.data) { setError(res.error); return }
    load(res.data)
    setStageOutcomeMap(stageOutcomeMapOf(res.data.stages.map((s) => ({ stage: s.stage, outcome: s.outcome }))))
    setNotice(t('admin.sales_stages.saved'))
  }

  function resetToCrm() {
    if (!list) return
    setNotice(null)
    setDraft(Object.fromEntries(list.stages.map((s) => [s.stage, s.crmDefault ?? 'pipeline'])))
  }

  if (!list && !error) return <div className="flex justify-center p-6"><Spinner /></div>

  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <Milestone className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.sales_stages.title')}</h2>
      </div>
      <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">{t('admin.sales_stages.description')}</p>

      <div className="mb-4 grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 sm:grid-cols-2 lg:grid-cols-3 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100">
        {STAGE_OUTCOMES.map((o) => {
          const Icon = OUTCOME_ICON[o]
          return (
            <div key={o} className="flex items-start gap-2">
              <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${OUTCOME_TONE[o]}`} />
              <div>
                <div className="font-semibold">{t(`admin.sales_stages.outcome.${o}`)}</div>
                <div className="opacity-80">{t(`admin.sales_stages.outcome_hint.${o}`)}</div>
              </div>
            </div>
          )
        })}
      </div>

      {list && !list.crm && (
        <p className="rounded-lg border border-gray-200 bg-white p-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
          {t('admin.sales_stages.no_crm')}
        </p>
      )}

      {list?.crm && (
        <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
          {!list.live && (
            <div className="mb-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
              <CloudOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{t('admin.sales_stages.not_live')}</span>
            </div>
          )}
          {unsaved > 0 && (
            <div className="mb-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{t('admin.sales_stages.unsaved_banner', { count: unsaved })}</span>
            </div>
          )}
          {list.stages.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">{t('admin.sales_stages.empty')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs font-semibold text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                  <tr>
                    <th className="px-3 py-2">{t('admin.sales_stages.col_stage')}</th>
                    {showGroup && <th className="px-3 py-2">{t('admin.sales_stages.col_pipeline')}</th>}
                    <th className="px-3 py-2">{t('admin.sales_stages.col_crm_says')}</th>
                    <th className="px-3 py-2">{t('admin.sales_stages.col_counts_as')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.stages.map((s) => {
                    const value = draft[s.stage] ?? s.outcome
                    const Icon = OUTCOME_ICON[value]
                    return (
                      <tr key={s.stage} className="border-t border-gray-100 dark:border-gray-800">
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-gray-900 dark:text-gray-100">{s.stage}</span>
                            {!s.saved && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-200" title={t('admin.sales_stages.new_hint')}>
                                <Sparkles className="h-3 w-3" />{t('admin.sales_stages.new')}
                              </span>
                            )}
                            {s.saved && !s.inCrm && list.live && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300" title={t('admin.sales_stages.not_in_crm_hint')}>
                                <CloudOff className="h-3 w-3" />{t('admin.sales_stages.not_in_crm')}
                              </span>
                            )}
                          </div>
                        </td>
                        {showGroup && <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{s.group ?? '—'}</td>}
                        <td className="px-3 py-2 text-gray-600 dark:text-gray-300">
                          {s.crmDefault ? t(`admin.sales_stages.crm_default.${s.crmDefault}`) : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Icon className={`h-4 w-4 shrink-0 ${OUTCOME_TONE[value]}`} />
                            <Select
                              aria-label={t('admin.sales_stages.col_counts_as')}
                              value={value}
                              onChange={(e) => { setNotice(null); setDraft((d) => ({ ...d, [s.stage]: e.target.value as StageOutcome })) }}
                              className="w-48"
                            >
                              {STAGE_OUTCOMES.map((o) => <option key={o} value={o}>{t(`admin.sales_stages.outcome.${o}`)}</option>)}
                            </Select>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
            <Button onClick={() => { void save() }} disabled={busy || !dirty || list.stages.length === 0}>
              {busy ? <Spinner className="mr-1 h-3.5 w-3.5" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {t('admin.sales_stages.save')}
            </Button>
            <Button variant="outline" onClick={resetToCrm} disabled={busy || list.stages.length === 0}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" />
              {t('admin.sales_stages.reset')}
            </Button>
            {notice && <span className="text-xs text-green-600 dark:text-green-400">{notice}</span>}
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{t(error)}</p>}

      <div className="mt-4 flex items-start gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800/40 dark:text-gray-300">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div>
          <div className="font-semibold">{t('admin.sales_stages.affects_title')}</div>
          <div>{t('admin.sales_stages.affects_desc')}</div>
        </div>
      </div>
    </section>
  )
}
