import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Info, ListChecks, Loader2, MessageCircleQuestion, Sparkles, XCircle, type LucideIcon } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { demoBriefLanguage } from '../../../shared/demoBrief.js'
import { formatTranscriptOffset } from '../../../shared/gong.js'
import { DISCOVERY_CALLS_MAX, DISCOVERY_STATUSES, type DealDiscoveryView, type DiscoveryItem, type DiscoveryStatus } from '../../../shared/dealDiscovery.js'

const STATUS: Record<DiscoveryStatus, { icon: LucideIcon; color: string }> = {
  missing: { icon: MessageCircleQuestion, color: 'text-red-600 dark:text-red-400' },
  unanswered: { icon: CircleHelp, color: 'text-amber-600 dark:text-amber-400' },
  answered: { icon: CheckCircle2, color: 'text-green-600 dark:text-green-400' },
}

/** v1.619.0: what the deal's calls covered of the discovery checklist. The AI runs only on the button. */
export function DealDiscoveryCard({ teamId, oppId }: { teamId: string; oppId: string }) {
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<DealDiscoveryView | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = useRef(true)

  useEffect(() => {
    open.current = true
    void api.get<DealDiscoveryView>(`/api/dashboards/deal-discovery?teamId=${encodeURIComponent(teamId)}&oppId=${encodeURIComponent(oppId)}`).then((res) => {
      if (open.current && res.data) setView(res.data)
    })
    return () => { open.current = false }
  }, [teamId, oppId])

  if (!view?.visible) return null

  const waiting = view.calls.filter((c) => c.state === 'waiting').length
  const read = view.calls.filter((c) => c.state === 'read').length
  const noTranscript = view.calls.filter((c) => c.state === 'none').length
  const unlinked = view.meetings - view.meetingsWithCall
  const checked = view.items.length > 0
  const count = (s: DiscoveryStatus) => view.items.filter((i) => i.status === s).length
  const blocked = view.blockedReason

  // A few calls per request, so each one finishes well inside a request's time
  // limit and what was read is kept. Closing the window stops after the current one.
  async function readCalls() {
    setError(null)
    let left = waiting
    const total = waiting
    setProgress({ done: 0, total })
    while (left > 0 && open.current) {
      const res = await api.post<DealDiscoveryView>('/api/dashboards/deal-discovery', { teamId, oppId, language: demoBriefLanguage(i18n.language) })
      if (!open.current) return
      if (!res.data) { setError(res.error ?? 'errors.dashboards.deal_discovery_failed'); break }
      setView(res.data)
      const now = res.data.calls.filter((c) => c.state === 'waiting').length
      if (now >= left) { setError('errors.dashboards.deal_discovery_failed'); break }
      left = now
      setProgress({ done: total - left, total })
    }
    setProgress(null)
  }

  return (
    <section className="mb-6 rounded-lg border border-gray-200 dark:border-gray-700">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800/50">
        <ListChecks className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('leader.deal_discovery.title')}</span>
        {checked && (
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 text-xs text-gray-600 dark:text-gray-400">
            {DISCOVERY_STATUSES.map((s) => {
              const Icon = STATUS[s].icon
              return <span key={s} className="flex items-center gap-1"><Icon className={cn('h-3.5 w-3.5 shrink-0', STATUS[s].color)} />{t(`leader.deal_discovery.count_${s}`, { n: count(s) })}</span>
            })}
          </span>
        )}
        {expanded ? <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-gray-400" />}
      </button>

      {expanded && (
        <div className="flex flex-col gap-4 border-t border-gray-200 px-3 py-3 dark:border-gray-700">
          <p className="text-xs text-gray-600 dark:text-gray-400">{t('leader.deal_discovery.about')}</p>

          {blocked === 'transcripts_off'
            ? <Line icon={Info}>{t('leader.deal_discovery.transcripts_off')}</Line>
            : view.calls.length === 0
              ? <Line icon={Info}>{t('leader.deal_discovery.no_calls')}</Line>
              : (
                <ul className="flex flex-col gap-1">
                  <li><Line icon={Info}>{t('leader.deal_discovery.calls_read', { read, total: view.calls.length })}</Line></li>
                  {noTranscript > 0 && <li><Line icon={AlertTriangle} warn>{t('leader.deal_discovery.no_transcript', { n: noTranscript })}</Line></li>}
                  {unlinked > 0 && <li><Line icon={AlertTriangle} warn>{t('leader.deal_discovery.unlinked', { n: unlinked })}</Line></li>}
                  {view.olderCalls > 0 && <li><Line icon={AlertTriangle} warn>{t('leader.deal_discovery.older', { max: DISCOVERY_CALLS_MAX, n: view.olderCalls })}</Line></li>}
                  {checked && waiting > 0 && !progress && <li><Line icon={AlertTriangle} warn>{t('leader.deal_discovery.waiting', { n: waiting })}</Line></li>}
                </ul>
              )}

          {waiting > 0 && (
            <span className="self-start" title={blocked && blocked !== 'transcripts_off' ? t(`activity.form.draft_blocked.${blocked}`) : undefined}>
              <Button type="button" size="sm" variant={checked ? 'outline' : 'default'} disabled={!!progress || !!blocked} onClick={() => void readCalls()}>
                {progress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {progress
                  ? t('leader.deal_discovery.busy', progress)
                  : t(checked ? 'leader.deal_discovery.read_new' : 'leader.deal_discovery.start', { n: waiting })}
              </Button>
            </span>
          )}
          {error && <p role="alert" className="flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400"><XCircle className="h-4 w-4 shrink-0" />{t(error)}</p>}

          {checked && DISCOVERY_STATUSES.map((s) => {
            const items = view.items.filter((i) => i.status === s)
            const Icon = STATUS[s].icon
            if (items.length === 0 && s !== 'missing') return null
            return (
              <div key={s} className="flex flex-col gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100"><Icon className={cn('h-4 w-4', STATUS[s].color)} />{t(`leader.deal_discovery.${s}`)}</h3>
                {items.length === 0
                  ? <p className="text-sm text-gray-500 dark:text-gray-400">{t('leader.deal_discovery.missing_none')}</p>
                  : <ul className="flex flex-col gap-2">{items.map((i) => <Item key={i.key} item={i} view={view} />)}</ul>}
              </div>
            )
          })}
          {checked && <p className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><Sparkles className="h-3 w-3 shrink-0" />{t('leader.deal_discovery.by_ai')}</p>}
        </div>
      )}
    </section>
  )
}

function Line({ icon: Icon, warn, children }: { icon: LucideIcon; warn?: boolean; children: React.ReactNode }) {
  return (
    <span className={cn('flex items-start gap-1.5 text-xs', warn ? 'text-amber-700 dark:text-amber-400' : 'text-gray-700 dark:text-gray-300')}>
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" />{children}
    </span>
  )
}

function Item({ item, view }: { item: DiscoveryItem; view: DealDiscoveryView }) {
  const { t } = useTranslation()
  return (
    <li className="text-sm">
      <p className="text-gray-900 dark:text-gray-100">
        {item.topic
          ? <><span className="font-medium">{t(`meddpicc.${item.topic}`)}:</span> {t(`leader.deal_discovery.topic.${item.topic}`)}</>
          : item.question}
      </p>
      {/* The newest answers are enough; the rest are in the calls. */}
      {item.finds.slice(0, 3).map((f) => {
        const call = view.calls.find((c) => c.callId === f.callId)
        return call && (
          <p key={f.callId} className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">
            {f.text || t('leader.deal_discovery.came_up')}{' '}
            <Link to={`/activities?openActivityId=${call.activityId}&startDate=${format(parseISO(call.date), 'yyyy-MM-dd')}`} title={call.title} className="whitespace-nowrap text-blue-600 hover:underline dark:text-blue-400">
              {t('leader.deal_discovery.at', { date: format(parseISO(call.date), 'MMM d'), time: formatTranscriptOffset(f.startMs) })}
            </Link>
          </p>
        )
      })}
    </li>
  )
}
