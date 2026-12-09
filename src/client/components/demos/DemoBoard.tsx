import { useEffect, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Building2, CalendarClock, CheckCircle2, ClipboardCheck, Clock, ExternalLink, Flame, MonitorPlay, PencilRuler, PlayCircle, Presentation, Target, User, Users, X } from 'lucide-react'
import { buttonVariants } from '../ui/button.js'
import { cn } from '../../lib/utils.js'
import { DEMO_BOARD_COLUMNS, groupDemosForBoard, type DemoBoardColumn } from '../../../shared/demoBoard.js'
import { typedDemoDeal, type DemoSummary } from '../../../shared/demoRecord.js'
import { followUpProgress } from '../../../shared/demoReview.js'
import { DemoStatusPill, DemoAutoEndedMark, DemoTemplateMark, MUTED_PILL, OK_PILL, ProductPill, formatDemoTime } from './demoUi.js'

// The leaders' board: the team's demos in four columns (Planning, Ready, Needs
// review, Reviewed), each with a top border in its own color. A card opens a drawer with the demo at a glance.

const COLUMN: Record<DemoBoardColumn, { icon: ComponentType<{ className?: string }>; head: string; top: string }> = {
  planning: { icon: PencilRuler, head: 'text-sky-700 dark:text-sky-300', top: 'border-t-sky-500 dark:border-t-sky-400' },
  ready: { icon: PlayCircle, head: 'text-amber-700 dark:text-amber-300', top: 'border-t-amber-500 dark:border-t-amber-400' },
  needs_review: { icon: ClipboardCheck, head: 'font-bold text-rose-700 dark:text-rose-400', top: 'border-t-rose-500 dark:border-t-rose-400' },
  reviewed: { icon: CheckCircle2, head: 'text-emerald-700 dark:text-emerald-300', top: 'border-t-emerald-500 dark:border-t-emerald-400' },
}

const LABEL = 'text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const ROW = 'flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200'
const ROW_ICON = 'mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500'

function Drawer({ demo, href, onClose }: { demo: DemoSummary; href: string; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const progress = followUpProgress(demo.followUps)
  const outcomes = [...demo.expectedOutcomes.map((k) => (k === 'other' && demo.expectedOutcomeOther ? demo.expectedOutcomeOther : t(`demos.outcome.${k}`))), ...demo.customOutcomes.map((o) => o.label)]
  return (
    <div className="fixed inset-0 z-50 flex justify-end print:hidden">
      <button type="button" aria-label={t('common.close')} className="absolute inset-0 bg-black/30 dark:bg-black/50" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label={demo.title} className="relative flex h-full w-full max-w-md flex-col border-l border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800">
        <div className="flex items-start gap-2 border-b border-gray-200 p-4 dark:border-gray-700">
          <div className="min-w-0 flex-1">
            <h3 className="flex items-start gap-2 text-base font-semibold text-gray-900 dark:text-gray-100">
              <Presentation className="mt-1 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="min-w-0 break-words">{demo.title}</span><span className="mt-1 inline-flex items-center gap-1"><DemoAutoEndedMark demo={demo} className="h-4 w-4" /><DemoTemplateMark demo={demo} className="h-4 w-4" /></span>
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <DemoStatusPill demo={demo} />
              <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><User className="h-3 w-3" />{demo.ownerName}</span>
            </div>
          </div>
          <button type="button" onClick={onClose} title={t('common.close')} aria-label={t('common.close')} className="rounded-md p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className={ROW}><CalendarClock className={ROW_ICON} /><span>{demo.scheduledStart ? formatDemoTime(demo.scheduledStart, i18n.language) : t('demos.no_time')}</span></div>
          <div className={ROW}><Clock className={ROW_ICON} /><span>{demo.meetingMinutes === null ? t('demos.no_length') : t('demos.minutes', { count: demo.meetingMinutes })}</span></div>
          {demo.subtypeName && <div className={ROW}><MonitorPlay className={ROW_ICON} /><span className="min-w-0 break-words">{demo.subtypeName}</span></div>}
          {demo.crm?.whatName && demo.crm.whatType !== 'Account' && <div className={ROW}><Target className={ROW_ICON} /><span className="min-w-0 break-words">{demo.crm.whatName}</span></div>}
          {(demo.crm?.accountName || demo.crm?.whatType === 'Account') && <div className={ROW}><Building2 className={ROW_ICON} /><span className="min-w-0 break-words">{demo.crm?.accountName ?? demo.crm?.whatName}</span></div>}
          {(() => {
            const typed = typedDemoDeal(demo)
            return typed && <div className={ROW}><Target className={ROW_ICON} /><span className="min-w-0 break-words">{typed.noDeal ? t('demos.plan_page.deal_none') : typed.deal}</span></div>
          })()}
          {demo.painLabel && <div className={ROW}><Flame className={ROW_ICON} /><span className="min-w-0 break-words">{demo.painLabel}</span></div>}
          {demo.products.length > 0 && <div className="flex flex-wrap gap-1">{demo.products.map((p) => <ProductPill key={p.id} product={p} />)}</div>}
          {demo.roles.length > 0 && (
            <div>
              <p className={LABEL}>{t('demos.form.field_roles')}</p>
              <div className="mt-1 flex flex-wrap gap-1">{demo.roles.map((r) => <span key={r} className={MUTED_PILL}><Users className="h-3 w-3" />{r}</span>)}</div>
            </div>
          )}
          {outcomes.length > 0 && <div><p className={LABEL}>{t('demos.form.field_outcomes')}</p><p className="mt-1 break-words text-sm text-gray-800 dark:text-gray-200">{outcomes.join('; ')}</p></div>}
          {(demo.outcome || demo.outcomeSummary || demo.nextStep || demo.followUps.length > 0) && (
            <div className="border-t border-gray-200 pt-3 dark:border-gray-700">
              <p className={LABEL}>{t('demos.review.title')}</p>
              {demo.outcome && <p className="mt-1"><span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t(`demos.review.outcome.${demo.outcome}`)}</span></p>}
              {demo.outcomeSummary && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-gray-200">{demo.outcomeSummary}</p>}
              {demo.nextStep && <p className="mt-2 break-words text-sm text-gray-800 dark:text-gray-200"><span className="text-xs text-gray-500 dark:text-gray-400">{t('demos.review.next_step_label')}: </span>{demo.nextStep}</p>}
              {demo.followUps.length > 0 && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.lifecycle.follow_ups', progress)}</p>}
            </div>
          )}
        </div>
        <div className="border-t border-gray-200 p-4 dark:border-gray-700">
          <Link to={href} className={buttonVariants({ size: 'sm' })}><ExternalLink className="h-3.5 w-3.5" />{t('demos.board.open_demo')}</Link>
        </div>
      </aside>
    </div>
  )
}

export function DemoBoard({ demos, hrefFor }: { demos: DemoSummary[]; hrefFor: (id: string) => string }) {
  const { t, i18n } = useTranslation()
  const [openId, setOpenId] = useState<string | null>(null)
  const groups = groupDemosForBoard(demos)
  const open = demos.find((d) => d.id === openId) ?? null
  return (
    <>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto md:grid-cols-2 xl:grid-cols-4 xl:overflow-hidden">
        {DEMO_BOARD_COLUMNS.map((key) => {
          const Icon = COLUMN[key].icon
          return (
            <section key={key} className={cn('flex min-h-0 flex-col rounded-lg border border-t-4 border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/50', COLUMN[key].top)}>
              <h3 className={cn('flex items-center gap-1.5 border-b border-gray-200 px-3 py-2 text-sm font-semibold dark:border-gray-700', COLUMN[key].head)}>
                <Icon className="h-4 w-4" />{t(`demos.board.${key}`)}
                <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-gray-700 dark:bg-gray-900 dark:text-gray-200">{groups[key].length}</span>
              </h3>
              <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 xl:overflow-y-auto">
                {groups[key].length === 0 && <p className="px-1 py-2 text-xs text-gray-500 dark:text-gray-400">{t('demos.board.empty')}</p>}
                {groups[key].map((d) => (
                  <button
                    key={d.id} type="button" onClick={() => setOpenId(d.id)}
                    className="flex flex-col gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-2 text-left transition-colors hover:border-indigo-300 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-indigo-600"
                  >
                    <span className="flex items-start gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
                      <Presentation className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="min-w-0 flex-1 break-words">{d.title}</span><span className="mt-0.5 inline-flex items-center gap-1"><DemoAutoEndedMark demo={d} /><DemoTemplateMark demo={d} /></span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300"><User className="h-3 w-3" />{d.ownerName}</span>
                    {d.subtypeName && <span className="inline-flex items-start gap-1 text-xs text-gray-600 dark:text-gray-300"><MonitorPlay className="mt-0.5 h-3 w-3 shrink-0" /><span className="min-w-0 break-words">{d.subtypeName}</span></span>}
                    <span className="text-xs text-gray-500 dark:text-gray-400">{d.scheduledStart ? formatDemoTime(d.scheduledStart, i18n.language) : t('demos.no_time')}</span>
                    {d.products.length > 0 && <span className="flex flex-wrap gap-1">{d.products.map((p) => <ProductPill key={p.id} product={p} />)}</span>}
                  </button>
                ))}
              </div>
            </section>
          )
        })}
      </div>
      {open && <Drawer demo={open} href={hrefFor(open.id)} onClose={() => setOpenId(null)} />}
    </>
  )
}
