import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, ChevronRight, CircleCheck, Hourglass, Lock, Plus, Puzzle } from 'lucide-react'
import { api } from '../../../lib/api.js'
import { cn } from '../../../lib/utils.js'
import { THEME_TEXT } from '../../demos/plan/planUi.js'
import { AI_ASSESSMENT_MAX_LEVEL } from '../../../../shared/aiAssessments.js'
import {
  SKILL_CONTENT_KINDS, SKILL_CONTENT_SECTION, SKILL_GAP_BELOW_LEVEL, SKILL_GAP_MIN_PEOPLE, SKILL_GAP_MIN_SCORED,
  totalSkillContent, type SkillCoverage, type SkillCoverageRow,
} from '../../../../shared/skillGaps.js'
import { DASH_THEAD, SortTh, useSort } from '../../leader/dashboardUi.js'

// Skill Coverage (v1.622.0), under Demo Readiness on Playbooks → Products: the
// team's weak skills against what Playbooks has to practice each with. The
// server answers visible: false to someone who may not see assessment scores.

const PILL = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium'
const OK = 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
const WAIT = 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'

export function SkillCoverageCard() {
  const { t } = useTranslation()
  const [data, setData] = useState<SkillCoverage | null>(null)
  const [open, setOpen] = useState(true)

  useEffect(() => {
    let stale = false
    // An extra on the page: when it can't be read, Products stands on its own.
    void api.get<SkillCoverage>('/api/playbooks/skill-coverage').then((res) => { if (!stale) setData(res.data ?? null) })
    return () => { stale = true }
  }, [])

  if (!data?.visible) return null
  const uncovered = data.rows.filter((r) => totalSkillContent(r.counts) === 0).length
  const message = !data.enough
    ? { icon: Hourglass, title: t('leader.skill_gaps.few_title'), text: t('admin.skill_coverage.few_hint', { scored: SKILL_GAP_MIN_SCORED, people: SKILL_GAP_MIN_PEOPLE }) }
    : data.rows.length === 0
      ? { icon: CircleCheck, title: t('leader.skill_gaps.none_title'), text: t('leader.skill_gaps.none_hint', { level: SKILL_GAP_BELOW_LEVEL, max: AI_ASSESSMENT_MAX_LEVEL }) }
      : null

  return (
    <div className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        {open ? <ChevronDown className="h-4 w-4 text-gray-400" /> : <ChevronRight className="h-4 w-4 text-gray-400" />}
        <Puzzle className={cn('h-4 w-4', THEME_TEXT)} />
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.skill_coverage.title')}</span>
        {!message && (
          <span className="ml-auto text-right text-xs text-gray-500 dark:text-gray-400">
            {uncovered === 0 ? t('admin.skill_coverage.all_covered') : t('admin.skill_coverage.summary', { uncovered, total: data.rows.length })}
          </span>
        )}
      </button>
      {open && (
        <div className="border-t border-gray-200 px-3 pb-3 pt-2 dark:border-gray-700">
          {message && (
            <div className="flex flex-col items-center gap-1 py-3 text-center">
              <message.icon className="h-6 w-6 text-gray-400 dark:text-gray-500" />
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{message.title}</p>
              <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{message.text}</p>
            </div>
          )}
          {!message && <CoverageTable rows={data.rows} />}
          <p className="mt-2 flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            <Lock className="mt-0.5 h-3 w-3 shrink-0" /><span>{t('admin.skill_coverage.note')}</span>
          </p>
        </div>
      )}
    </div>
  )
}

function CoverageTable({ rows }: { rows: SkillCoverageRow[] }) {
  const { t } = useTranslation()
  const sort = useSort(rows, {
    name: (r) => r.name,
    level: (r) => r.avgLevel,
    status: (r) => totalSkillContent(r.counts),
    ...Object.fromEntries(SKILL_CONTENT_KINDS.map((k) => [k, (r: SkillCoverageRow) => r.counts[k]])),
  })
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead className={DASH_THEAD}>
          <tr>
            <SortTh label={t('admin.skill_coverage.col_skill')} colKey="name" sort={sort} />
            <SortTh label={t('admin.skill_coverage.col_level')} colKey="level" sort={sort} />
            {SKILL_CONTENT_KINDS.map((k) => <SortTh key={k} label={t(`admin.skill_coverage.cols.${k}`)} colKey={k} sort={sort} align="right" />)}
            <SortTh label={t('admin.skill_coverage.col_status')} colKey="status" sort={sort} />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
          {sort.sorted.map((r) => (
            <tr key={r.key}>
              <td className="px-3 py-1.5">
                <p className="font-medium text-gray-900 dark:text-gray-100">{r.name}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{r.assessmentName}</p>
              </td>
              <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-gray-700 dark:text-gray-200">
                {t('leader.ai_assessments.level_of', { level: r.avgLevel, max: AI_ASSESSMENT_MAX_LEVEL })}
              </td>
              {SKILL_CONTENT_KINDS.map((k) => (
                <td key={k} className={cn('px-3 py-1.5 text-right tabular-nums', r.counts[k] > 0 ? 'font-medium text-emerald-700 dark:text-emerald-300' : 'text-gray-400 dark:text-gray-500')}>
                  {r.counts[k]}
                </td>
              ))}
              <td className="px-3 py-1.5">
                {totalSkillContent(r.counts) > 0
                  ? <span className={cn(PILL, OK)}><Check className="h-3 w-3" />{t('admin.skill_coverage.covered')}</span>
                  : <Link to={`/playbooks?section=${SKILL_CONTENT_SECTION.open_question}`} className={cn(PILL, WAIT, 'hover:underline')}><Plus className="h-3 w-3" />{t('admin.skill_coverage.add')}</Link>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
