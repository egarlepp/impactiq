import { useState, type ComponentType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clock, Flame, HelpCircle, Info, ListChecks, MessageCircleQuestion,
  Scissors, ShieldQuestion, Swords, Target, User, Users,
} from 'lucide-react'
import { Button } from '../ui/button.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { cn } from '../../lib/utils.js'
import type { DiscoveryImpactType } from '../../../shared/demoContent.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import { MarkdownProse } from '../ui/markdown-prose.js'
import { NoteTitle } from './DemoNotePicker.js'
import { CARD, MUTED_PILL, OK_PILL, ProductPill, WARN_PILL, formatDemoTime } from './demoUi.js'

// One demo's run sheet (the Run sheet tab of the Demos page): the steps that
// fit the meeting and the content to prepare from. Prints as a page to take
// along; the card with the meeting's facts shows only on paper, since the page
// has them on Overview. Every section folds, and so does each step; paper
// always gets everything, folded or not.

const SECTION_TITLE = 'flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100'
/** Folded content stays in the page so it still prints. */
const FOLDED = 'hidden print:block'
const LABEL = 'text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
const BODY = 'text-sm text-gray-800 dark:text-gray-200'

const IMPACT: Record<DiscoveryImpactType, { icon: typeof Info; className: string }> = {
  ok: { icon: CheckCircle2, className: 'text-emerald-600 dark:text-emerald-400' },
  warn: { icon: AlertTriangle, className: 'text-amber-600 dark:text-amber-400' },
  info: { icon: Info, className: 'text-sky-600 dark:text-sky-400' },
}

/** A run sheet card that folds from its title. */
function Section({ icon: Icon, title, actions, className, children }: {
  icon: ComponentType<{ className?: string }>; title: string; actions?: (open: boolean) => ReactNode; className?: string; children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  return (
    <section className={cn(CARD, className)}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={cn(SECTION_TITLE, 'min-w-0 flex-1 text-left')}>
          {open ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 print:hidden" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400 print:hidden" />}
          <Icon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />{title}
        </button>
        {actions?.(open)}
      </div>
      <div className={cn('mt-3', !open && FOLDED)}>{children}</div>
    </section>
  )
}

export function DemoRunSheet({ demo }: { demo: DemoDetail }) {
  const { t, i18n } = useTranslation()
  const productName = new Map(demo.products.map((p) => [p.id, p.name]))
  const several = demo.products.length > 1
  // Steps the reader has folded, by id.
  const [foldedSteps, setFoldedSteps] = useState<ReadonlySet<string>>(new Set())
  const toggleStep = (id: string) => setFoldedSteps((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const allFolded = demo.plan.steps.length > 0 && demo.plan.steps.every((x) => foldedSteps.has(x.id))
  const timeCut = demo.plan.cut.filter((c) => c.reason === 'time')
  const outcomes = demo.expectedOutcomes.map((k) => (k === 'other' && demo.expectedOutcomeOther ? demo.expectedOutcomeOther : t(`demos.outcome.${k}`)))

  const facts: { icon: typeof Info; label: string; value: string }[] = [
    { icon: CalendarClock, label: t('demos.sheet.when'), value: demo.scheduledStart ? formatDemoTime(demo.scheduledStart, i18n.language) : t('demos.no_time') },
    { icon: Clock, label: t('demos.sheet.length'), value: demo.meetingMinutes === null ? t('demos.no_length') : t('demos.minutes', { count: demo.meetingMinutes }) },
    { icon: Users, label: t('demos.form.field_roles'), value: demo.roles.join(', ') || t('demos.sheet.not_set') },
    { icon: Flame, label: t('demos.form.field_pain'), value: demo.painLabel ?? t('demos.sheet.not_set') },
    { icon: Target, label: t('demos.form.field_outcomes'), value: outcomes.join('; ') || t('demos.sheet.not_set') },
    ...(demo.isOwner ? [] : [{ icon: User, label: t('demos.sheet.owner'), value: demo.ownerName }]),
  ]

  return (
    <div className="flex w-full flex-col gap-4">
      <section className={cn(CARD, 'hidden print:block')}>
        <p className={LABEL}>{t('demos.sheet.kicker')}</p>
        <h2 className="mt-1 break-words text-xl font-semibold text-gray-900 dark:text-gray-100">{demo.title}</h2>
        <div className="mt-2 flex flex-wrap gap-1">{demo.products.map((p) => <ProductPill key={p.id} product={p} />)}</div>
        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {facts.map((f) => (
            <div key={f.label} className="flex items-start gap-2">
              <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
              <div className="min-w-0">
                <dt className={LABEL}>{f.label}</dt>
                <dd className={cn(BODY, 'break-words')}>{f.value}</dd>
              </div>
            </div>
          ))}
        </dl>
        {demo.notes.trim() && (
          <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700">
            <p className={LABEL}>{t('demos.form.field_notes')}</p>
            <p className={cn(BODY, 'mt-1 whitespace-pre-wrap break-words')}>{demo.notes}</p>
          </div>
        )}
        {demo.attachedNotes.length > 0 && (
          <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700">
            <p className={LABEL}>{t('demos.notes.field')}</p>
            <ul className="mt-1.5 flex flex-col gap-2">
              {demo.attachedNotes.map((n) => (
                <li key={n.id} className="rounded-md border border-gray-200 p-2.5 dark:border-gray-700 print:break-inside-avoid">
                  <NoteTitle note={n} />
                  <MarkdownProse className={cn(BODY, 'mt-1 break-words')}>{n.body}</MarkdownProse>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <Section
        icon={ListChecks} title={t('demos.sheet.steps_title')}
        actions={(open) => open && demo.plan.steps.length > 1 && (
          <Button type="button" size="sm" variant="ghost" className="print:hidden" onClick={() => setFoldedSteps(allFolded ? new Set() : new Set(demo.plan.steps.map((x) => x.id)))}>
            {allFolded ? <ChevronsUpDown className="h-3.5 w-3.5" /> : <ChevronsDownUp className="h-3.5 w-3.5" />}{t(allFolded ? 'demos.sheet.expand_all' : 'demos.sheet.collapse_all')}
          </Button>
        )}
      >
        {demo.plan.steps.length === 0 ? (
          <div className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('demos.form.plan_no_steps')}</div>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-1">
              <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.plan.steps_minutes', { count: demo.plan.steps.length, minutes: demo.plan.plannedMinutes })}</span>
              {demo.plan.meetingMinutes !== null && <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.plan.reserve', { minutes: demo.plan.reserveMinutes })}</span>}
              {timeCut.length > 0 && <span className={WARN_PILL}><Scissors className="h-3 w-3" />{t('demos.plan.cut_count', { count: timeCut.length })}</span>}
            </div>
            <ol className="flex flex-col gap-3">
              {demo.plan.steps.map((s, i) => (
                <li key={s.id} className="break-inside-avoid rounded-md border border-gray-200 p-3 dark:border-gray-700">
                  <button type="button" onClick={() => toggleStep(s.id)} aria-expanded={!foldedSteps.has(s.id)} className="flex w-full flex-wrap items-center gap-2 text-left">
                    {foldedSteps.has(s.id) ? <ChevronRight className="h-4 w-4 shrink-0 text-gray-400 print:hidden" /> : <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 print:hidden" />}
                    <DynamicIcon name={s.icon} className="h-4 w-4 shrink-0" style={s.iconColor ? { color: s.iconColor } : undefined} />
                    <span className="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{i + 1}. {s.title}</span>
                    <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.minutes', { count: s.durationMinutes })}</span>
                    {s.optional && <span className={MUTED_PILL}><HelpCircle className="h-3 w-3" />{t('admin.demo_steps.optional')}</span>}
                    {several && <span className="text-xs text-gray-500 dark:text-gray-400">{productName.get(s.productId)}</span>}
                  </button>
                  <div className={cn(foldedSteps.has(s.id) && FOLDED)}>
                  {s.why && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{s.why}</p>}
                  {s.talkTrack.length > 0 && (
                    <div className="mt-2">
                      <p className={LABEL}>{t('demos.sheet.say')}</p>
                      <ul className={cn(BODY, 'mt-1 list-disc space-y-1 pl-5')}>{s.talkTrack.map((line, j) => <li key={j}>{line}</li>)}</ul>
                    </div>
                  )}
                  {s.doSteps.length > 0 && (
                    <div className="mt-2">
                      <p className={LABEL}>{t('demos.sheet.do')}</p>
                      <ol className={cn(BODY, 'mt-1 list-decimal space-y-1 pl-5')}>
                        {s.doSteps.map((d, j) => (
                          <li key={j}>
                            <span className="font-medium">{d.action}</span>
                            {d.nav && <span className="text-gray-500 dark:text-gray-400"> · {d.nav}</span>}
                            {d.tip && <span className="block text-xs text-gray-500 dark:text-gray-400">{d.tip}</span>}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {s.keyPoints.length > 0 && (
                    <div className="mt-2">
                      <p className={LABEL}>{t('demos.sheet.land')}</p>
                      <ul className={cn(BODY, 'mt-1 list-disc space-y-1 pl-5')}>{s.keyPoints.map((line, j) => <li key={j}>{line}</li>)}</ul>
                    </div>
                  )}
                  {s.checkIn && (
                    <div className="mt-2">
                      <p className={LABEL}>{t('demos.sheet.check_in')}</p>
                      <p className={cn(BODY, 'mt-1 italic')}>{s.checkIn}</p>
                    </div>
                  )}
                  </div>
                </li>
              ))}
            </ol>
            {timeCut.length > 0 && (
              <div className="mt-3 break-inside-avoid border-t border-gray-200 pt-3 dark:border-gray-700">
                <p className={LABEL}>{t('demos.plan.cut_title')}</p>
                <p className={cn(BODY, 'mt-1')}>{timeCut.map((c) => `${c.step.title} (${t('demos.minutes', { count: c.step.durationMinutes })})`).join(' · ')}</p>
              </div>
            )}
          </>
        )}
      </Section>

      {demo.discovery.length > 0 && (
        <Section icon={MessageCircleQuestion} title={t('demos.sheet.discovery_title')}>
          <ul className="flex flex-col gap-3">
            {demo.discovery.map((q) => (
              <li key={q.id} className="break-inside-avoid">
                <p className={cn(BODY, 'font-medium')}>{q.question}{several && <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{productName.get(q.productId)}</span>}</p>
                {q.hint && <p className="text-xs text-gray-500 dark:text-gray-400">{q.hint}</p>}
                <ul className="mt-1 flex flex-col gap-1">
                  {q.options.map((o) => {
                    const Impact = IMPACT[o.impactType].icon
                    return (
                      <li key={o.label} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                        <Impact className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', IMPACT[o.impactType].className)} />
                        <span><span className="font-medium">{o.label}</span>{o.impactText && <span className="text-gray-500 dark:text-gray-400"> · {o.impactText}</span>}</span>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {demo.closingQuestions.length > 0 && (
        <Section icon={Target} title={t('demos.sheet.closing_title')} className="break-inside-avoid">
          <ul className="flex flex-col gap-2">
            {demo.closingQuestions.map((c) => (
              <li key={c.productId} className={BODY}>
                <span className="italic">{c.question}</span>
                {several && <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{c.productName}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {demo.objections.length > 0 && (
        <Section icon={ShieldQuestion} title={t('demos.sheet.objections_title')}>
          <dl className="flex flex-col gap-3">
            {demo.objections.map((o) => (
              <div key={o.id} className="break-inside-avoid">
                <dt className={cn(BODY, 'font-medium')}>{o.question}{several && <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{productName.get(o.productId)}</span>}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300">{o.answer}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {demo.competitors.length > 0 && (
        <Section icon={Swords} title={t('demos.sheet.competitors_title')}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {demo.competitors.map((c) => (
              <div key={c.id} className="break-inside-avoid rounded-md border border-gray-200 p-3 dark:border-gray-700">
                <p className={cn(BODY, 'font-semibold')}>{c.competitor}{several && <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{productName.get(c.productId)}</span>}</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {c.points.map((p, j) => (
                    <li key={j} className="text-sm text-gray-700 dark:text-gray-300">
                      <span className="font-medium">{p.headline}</span>
                      {p.detail && <span className="block text-xs text-gray-500 dark:text-gray-400">{p.detail}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
