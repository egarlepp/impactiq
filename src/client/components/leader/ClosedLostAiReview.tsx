import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import {
  AlertTriangle, CalendarDays, CircleHelp, Hourglass, Loader2, MonitorPlay, RefreshCw, SearchX, Sparkles, StickyNote, TriangleAlert, XCircle,
  type LucideIcon,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Spinner } from '../ui/spinner.js'
import { demoBriefLanguage } from '../../../shared/demoBrief.js'
import { LOST_REVIEW_SECTIONS, type ClosedLostAiView, type LostReviewSection, type LostReviewSource } from '../../../shared/closedLostAi.js'

const SECTION_ICON: Record<LostReviewSection, LucideIcon> = { stated: SearchX, concerns: TriangleAlert, open: Hourglass }
const SOURCE_ICON: Record<LostReviewSource['kind'], LucideIcon> = { activity: CalendarDays, note: StickyNote, ai_note: Sparkles, demo: MonitorPlay }

const sourceHref = (s: LostReviewSource): string =>
  s.demoId ? `/demos/${s.demoId}` : `/activities?openActivityId=${s.activityId}&startDate=${format(parseISO(s.date), 'yyyy-MM-dd')}`

/** v1.618.0: what the team wrote down about a lost deal. Opens on the saved review; the AI runs only on the button. */
export function ClosedLostAiReview({ teamId, opp, onClose, onWritten }: {
  teamId: string
  opp: { id: string; name: string }
  onClose: () => void
  onWritten: () => void
}) {
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<ClosedLostAiView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = useRef(true)

  useEffect(() => {
    open.current = true
    void api.get<ClosedLostAiView>(`/api/dashboards/closed-lost-review/ai?teamId=${encodeURIComponent(teamId)}&oppId=${encodeURIComponent(opp.id)}`).then((res) => {
      if (!open.current) return
      if (res.data) setView(res.data)
      else setError(res.error ?? 'errors.dashboards.lost_review_failed')
    })
    return () => { open.current = false }
  }, [teamId, opp.id])

  async function write() {
    setBusy(true); setError(null)
    const res = await api.post<ClosedLostAiView>('/api/dashboards/closed-lost-review/ai', { teamId, oppId: opp.id, language: demoBriefLanguage(i18n.language) })
    if (res.data) onWritten()
    if (!open.current) return
    setBusy(false)
    if (res.data) setView(res.data)
    else setError(res.error ?? 'errors.dashboards.lost_review_failed')
  }

  const review = view?.review ?? null
  const numberOf = new Map(view?.sources.map((s, i) => [s.key, i + 1]))

  return (
    <Dialog open onClose={onClose} title={opp.name} titleIcon={SearchX}>
      <div className="flex flex-col gap-5">
        <p className="text-sm text-gray-600 dark:text-gray-400">{t('leader.lost_review.about')}</p>
        {!view && !error && <div className="flex justify-center py-8"><Spinner className="h-5 w-5" /></div>}

        {view && view.readable === 0 && !review && (
          <p className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-400"><CircleHelp className="h-4 w-4 shrink-0" />{t('errors.dashboards.lost_review_nothing')}</p>
        )}

        {review && LOST_REVIEW_SECTIONS.map((section) => {
          const Icon = SECTION_ICON[section]
          return (
            <section key={section} className="flex flex-col gap-1.5">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100"><Icon className="h-4 w-4 text-gray-500 dark:text-gray-400" />{t(`leader.lost_review.${section}`)}</h3>
              {review[section].length === 0
                ? <p className="text-sm text-gray-500 dark:text-gray-400">{t(`leader.lost_review.${section}_none`)}</p>
                : (
                  <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-gray-800 dark:text-gray-200">
                    {review[section].map((p, i) => (
                      <li key={i}>
                        {p.text}
                        {p.sources.map((k) => {
                          const s = view!.sources.find((x) => x.key === k)
                          return s && (
                            <Link
                              key={k}
                              to={sourceHref(s)}
                              title={s.title}
                              className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded bg-gray-200 px-1 align-text-top text-[10px] font-medium text-gray-700 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                            >
                              {numberOf.get(k)}
                            </Link>
                          )
                        })}
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          )
        })}

        {review && view!.sources.length > 0 && (
          <section className="flex flex-col gap-1.5 border-t border-gray-200 pt-4 dark:border-gray-700">
            <h3 className="text-xs font-semibold text-gray-600 dark:text-gray-400">{t('leader.lost_review.sources')}</h3>
            <ol className="flex flex-col gap-1 text-xs">
              {view!.sources.map((s, i) => {
                const Icon = SOURCE_ICON[s.kind]
                return (
                  <li key={s.key} className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400">
                    <span className="w-4 shrink-0 text-right tabular-nums">{i + 1}</span>
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="shrink-0">{t(`leader.lost_review.kind.${s.kind}`)}</span>
                    <Link to={sourceHref(s)} className="min-w-0 truncate text-blue-600 hover:underline dark:text-blue-400">{s.title}</Link>
                    <span className="ml-auto shrink-0 tabular-nums">{format(parseISO(s.date), 'MMM d, yyyy')}</span>
                  </li>
                )
              })}
            </ol>
          </section>
        )}

        {review?.outdated && (
          <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />{t('leader.lost_review.outdated')}</p>
        )}
        {view && (view.canWrite || view.blockedReason) && (
          <span className="self-start" title={view.blockedReason ? t(`activity.form.draft_blocked.${view.blockedReason}`) : undefined}>
            <Button type="button" size="sm" variant={review ? 'outline' : 'default'} disabled={busy || !view.canWrite} onClick={() => void write()}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : review ? <RefreshCw className="mr-1.5 h-4 w-4" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
              {busy ? t('leader.lost_review.busy') : review ? t('leader.lost_review.rewrite') : t('leader.lost_review.write')}
            </Button>
          </span>
        )}
        {error && <p role="alert" className="flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400"><XCircle className="h-4 w-4 shrink-0" />{t(error)}</p>}
        {review && (
          <p className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><Sparkles className="h-3 w-3" />{t('leader.lost_review.by_ai', { when: format(parseISO(review.writtenAt), 'MMM d, yyyy') })}</p>
        )}
      </div>
    </Dialog>
  )
}
