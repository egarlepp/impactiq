import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertCircle, CalendarClock, CheckCircle2, Clock, Eye, Flame, PlayCircle, Plus, Presentation, User, Users, XCircle } from 'lucide-react'
import { api } from '../../lib/api.js'
import { buttonVariants } from '../ui/button.js'
import { SingleSelect } from '../ui/single-select.js'
import { Spinner } from '../ui/spinner.js'
import { cn } from '../../lib/utils.js'
import { demoPhase, type DemoSummary } from '../../../shared/demoRecord.js'
import { CARD, ERROR_BOX, INFO_PILL, MUTED_PILL, OK_PILL, ProductPill, WARN_PILL, formatDemoTime } from './demoUi.js'

// The Demos page's first view: the demos a person planned, newest meeting
// first. Leaders can switch to the demos of the teams they lead.

type Scope = 'mine' | 'team'

function StatusPill({ demo }: { demo: DemoSummary }) {
  const { t } = useTranslation()
  if (demo.status === 'completed') return <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.status.completed')}</span>
  if (demo.status === 'abandoned') return <span className={MUTED_PILL}><XCircle className="h-3 w-3" />{t('demos.status.abandoned')}</span>
  if (demo.status === 'in_progress') return <span className={INFO_PILL}><PlayCircle className="h-3 w-3" />{t('demos.status.in_progress')}</span>
  const phase = demoPhase(demo.scheduledStart, demo.meetingMinutes)
  if (phase === 'start') return <span className={WARN_PILL}><PlayCircle className="h-3 w-3" />{t('demos.status.starting_soon')}</span>
  if (phase === 'review') return <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.status.meeting_passed')}</span>
  return <span className={INFO_PILL}><CalendarClock className="h-3 w-3" />{t('demos.status.planned')}</span>
}

export function DemoList() {
  const { t, i18n } = useTranslation()
  const [scope, setScope] = useState<Scope>('mine')
  const [demos, setDemos] = useState<DemoSummary[] | null>(null)
  const [canSeeTeam, setCanSeeTeam] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setDemos(null)
    setError(null)
    void api.get<DemoSummary[]>(`/api/demos?scope=${scope}`).then((res) => {
      if (cancelled) return
      if (!res.data) setError(res.error ?? 'errors.network')
      setDemos(res.data ?? [])
      if (res.data) setCanSeeTeam(res.meta['canSeeTeam'] === true)
    })
    return () => { cancelled = true }
  }, [scope])

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {canSeeTeam && (
          <SingleSelect
            label={t('demos.list.scope_label')}
            labelIcon={Eye}
            value={scope}
            onChange={(v) => setScope(v === 'team' ? 'team' : 'mine')}
            options={[{ value: 'mine', label: t('demos.list.scope_mine') }, { value: 'team', label: t('demos.list.scope_team') }]}
          />
        )}
        {demos && <span className={MUTED_PILL}><Presentation className="h-3 w-3" />{t('demos.list.count', { count: demos.length })}</span>}
        <Link to="/demos/new" className={cn(buttonVariants({ size: 'sm' }), 'ml-auto')}>
          <Plus className="h-3.5 w-3.5" />{t('demos.plan_a_demo')}
        </Link>
      </div>

      {error && <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}

      {!demos && <div className="flex justify-center p-10"><Spinner /></div>}

      {demos && demos.length === 0 && !error && (
        <div className={cn(CARD, 'flex flex-col items-center gap-2 py-10 text-center')}>
          <Presentation className="h-8 w-8 text-indigo-500 dark:text-indigo-400" />
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t(scope === 'team' ? 'demos.list.empty_team' : 'demos.list.empty')}</p>
          {scope === 'mine' && <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('demos.list.empty_hint')}</p>}
        </div>
      )}

      {demos && demos.length > 0 && (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {demos.map((d) => (
            <li key={d.id}>
              <Link to={`/demos/${d.id}`} className={cn(CARD, 'flex h-full flex-col gap-2 transition-colors hover:border-indigo-300 dark:hover:border-indigo-600')}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{d.title}</h3>
                  <StatusPill demo={d} />
                </div>
                <div className="flex flex-wrap gap-1">
                  {d.products.map((p) => <ProductPill key={p.id} product={p} />)}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-gray-500 dark:text-gray-400">
                  <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />{d.scheduledStart ? formatDemoTime(d.scheduledStart, i18n.language) : t('demos.no_time')}</span>
                  <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{d.meetingMinutes === null ? t('demos.no_length') : t('demos.minutes', { count: d.meetingMinutes })}</span>
                  {d.painLabel && <span className="inline-flex items-center gap-1"><Flame className="h-3.5 w-3.5" />{d.painLabel}</span>}
                  {d.roles.length > 0 && <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{t('demos.list.roles', { count: d.roles.length })}</span>}
                  {!d.isOwner && <span className="inline-flex items-center gap-1"><User className="h-3.5 w-3.5" />{d.ownerName}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
