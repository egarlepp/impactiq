import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, ChevronRight, ListChecks, Rocket } from 'lucide-react'
import { Spinner } from '../../ui/spinner.js'
import { DynamicIcon } from '../../ui/icon-picker.js'
import { cn } from '../../../lib/utils.js'
import { THEME_TEXT } from '../../demos/plan/planUi.js'
import { usePlaybookSetup } from './usePlaybookSetup.js'
import { productReadiness, type SetupContentKey } from '../../../../shared/playbookSetup.js'

// Demo Readiness (v1.591.0): on Playbooks → Products, one row per active product with what a demo of it
// has to draw on. Use Cases and Steps are what make a product ready (with published and on a team); the
// rest only make its demos richer. Content kept for All products shows as +n, since every demo gets it.
// Read again whenever the product list changes (refreshKey).

const COLUMNS: SetupContentKey[] = ['useCases', 'steps', 'discovery', 'pains', 'valueStatements', 'stories', 'objections', 'competitors', 'rescue']
const REQUIRED: readonly SetupContentKey[] = ['useCases', 'steps']
const TH = 'whitespace-nowrap bg-gray-50 px-1.5 py-1.5 text-xs font-semibold text-gray-600 dark:bg-gray-900 dark:text-gray-300'
const PILL = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium'
const OK = 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
const WAIT = 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
const NONE = 'border-gray-200 bg-white text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'

export function DemoReadinessTable({ refreshKey }: { refreshKey: unknown }) {
  const { t } = useTranslation()
  const { status, loading } = usePlaybookSetup(refreshKey)
  const [open, setOpen] = useState(true)
  if (!status) return loading ? <div className="flex justify-center py-3"><Spinner className="h-4 w-4" /></div> : null
  if (status.products.length === 0) return null
  const rows = status.products.map((p) => ({ p, r: productReadiness(p, status.shared) }))
  const ready = rows.filter(({ r }) => r.ready).length

  return (
    <div className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        {open ? <ChevronDown className="h-4 w-4 text-gray-400" /> : <ChevronRight className="h-4 w-4 text-gray-400" />}
        <Rocket className={cn('h-4 w-4', THEME_TEXT)} />
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.playbook_setup.readiness.title')}</span>
        <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">{t('admin.playbook_setup.readiness.summary', { ready, total: rows.length })}</span>
      </button>
      {open && (
        <div className="border-t border-gray-200 px-3 pb-3 pt-2 dark:border-gray-700">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <th className={cn(TH, 'text-left')}>{t('admin.playbook_setup.readiness.product')}</th>
                  <th className={cn(TH, 'text-left')}>{t('admin.playbook_setup.readiness.ready_col')}</th>
                  <th className={cn(TH, 'text-left')}>{t('admin.playbook_setup.readiness.status')}</th>
                  <th className={cn(TH, 'text-right')}>{t('admin.playbook_setup.readiness.teams')}</th>
                  {COLUMNS.map((c) => <th key={c} className={cn(TH, 'text-right')}>{t(`admin.playbook_setup.readiness.cols.${c}`)}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {rows.map(({ p, r }) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap px-1.5 py-1.5 font-medium text-gray-900 dark:text-gray-100">
                      <span className="inline-flex items-center gap-1.5">
                        {p.icon
                          ? <DynamicIcon name={p.icon} className={cn('h-4 w-4 shrink-0', p.iconColor ? '' : 'text-indigo-600 dark:text-indigo-400')} style={p.iconColor ? { color: p.iconColor } : undefined} />
                          : <span className="h-4 w-4 shrink-0" aria-hidden />}
                        {p.name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-1.5 ">
                      {r.ready ? (
                        <span className={cn(PILL, OK)}><Check className="h-3 w-3" />{t('admin.playbook_setup.readiness.ready')}</span>
                      ) : (
                        <Link to={`/playbooks?section=setup_guide&product=${p.id}`} className={cn(PILL, NONE, 'hover:underline')}>
                          <ListChecks className="h-3 w-3" />{t('admin.playbook_setup.readiness.walk')}
                        </Link>
                      )}
                    </td>
                    <td className="px-1.5 py-1.5">
                      <span className={cn(PILL, r.published ? OK : WAIT)}>{t(`admin.products.demo_status_${p.demoStatus}`)}</span>
                    </td>
                    <td className={cn('px-1.5 py-1.5 text-right tabular-nums', p.teamCount > 0 ? 'text-gray-700 dark:text-gray-200' : 'font-semibold text-amber-700 dark:text-amber-300')}>
                      {p.teamCount}
                    </td>
                    {COLUMNS.map((c) => {
                      const own = p.own[c]
                      const shared = status.shared[c]
                      const blocking = REQUIRED.includes(c) && own + shared === 0
                      return (
                        <td key={c} className={cn(
                          'whitespace-nowrap px-1.5 py-1.5 text-right tabular-nums',
                          blocking ? 'font-semibold text-amber-700 dark:text-amber-300'
                            : own + shared > 0 ? 'font-medium text-emerald-700 dark:text-emerald-300' : 'text-gray-400 dark:text-gray-500',
                        )}>
                          {own}{shared > 0 && <span className="text-gray-500 dark:text-gray-400">+{shared}</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{t('admin.playbook_setup.readiness.hint')}</p>
        </div>
      )}
    </div>
  )
}
