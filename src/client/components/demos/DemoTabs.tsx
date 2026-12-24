import { CardBar } from '../ui/card-bar.js'
import { groupStepsByUseCase, hasNamedGroup } from '../../../shared/demoUseCases.js'
import { UseCaseGroupHead } from './UseCaseGroupHead.js'
import { ScriptLeftOut, ScriptPlanPills } from './DemoScriptMarks.js'
import { useState, type ComponentType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { demoReviewLine, reviewPickText } from '../../../shared/demoReview.js'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, Building2, CalendarCheck, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, Circle, ClipboardCheck, Clock, ClosedCaption, ExternalLink, Flag, FlaskConical, Flame, History, ListChecks, Lock,
  MapPin, MonitorPlay, Pencil, PlayCircle, Presentation, Scissors, StickyNote, Tag, Target, TrendingUp, User, Users,
} from 'lucide-react'
import { Button, buttonVariants } from '../ui/button.js'
import { DynamicIcon, getIconComponent } from '../ui/icon-picker.js'
import { MarkdownProse } from '../ui/markdown-prose.js'
import { Spinner } from '../ui/spinner.js'
import { cn } from '../../lib/utils.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { demoPhase, type DemoDetail, type DemoHistory, type DemoHistoryActivity, type DemoHistoryGroup, type DemoSummary } from '../../../shared/demoRecord.js'
import type { DemoProjectItem, DemoProjects } from '../../../shared/demoProjects.js'
import { followUpProgress } from '../../../shared/demoReview.js'
import { NoteTitle } from './DemoNotePicker.js'
import { DemoPeopleCard } from './DemoPeopleCard.js'
import { DemoBriefCard } from './DemoBriefCard.js'
import { CARD, INFO_PILL, MUTED_PILL, OK_PILL, ProductPill, WARN_PILL, formatDemoAcv, formatDemoDay, formatDemoTime, localDay } from './demoUi.js'

// The Demos page's tabs other than the run sheet and the review: Overview,
// Lifecycle, Projects, History and Notes. Each reads the demo the page already
// loaded; only Projects and History have their own request (made by the page).

export type DemoTab = 'overview' | 'runsheet' | 'lifecycle' | 'projects' | 'history' | 'review' | 'coaching' | 'notes'
export const DEMO_TABS: readonly DemoTab[] = ['overview', 'runsheet', 'lifecycle', 'projects', 'history', 'review', 'coaching', 'notes']

export function isDemoTab(v: unknown): v is DemoTab {
  return typeof v === 'string' && (DEMO_TABS as readonly string[]).includes(v)
}

export const SECTION_TITLE = 'flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100'
export const LABEL = 'text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'
export const BODY = 'text-sm text-gray-800 dark:text-gray-200'
const ACCENT = 'h-4 w-4 text-indigo-600 dark:text-indigo-400'
const MUTED = 'text-sm text-gray-500 dark:text-gray-400'

type Icon = ComponentType<{ className?: string }>

function Empty({ icon: IconC, title, hint }: { icon: Icon; title: string; hint?: string }) {
  return (
    <div className={cn(CARD, 'flex flex-col items-center gap-2 py-8 text-center')}>
      <IconC className="h-7 w-7 text-indigo-500 dark:text-indigo-400" />
      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
      {hint && <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  )
}

function useExpectedOutcomes(demo: DemoSummary): string[] {
  const { t } = useTranslation()
  return [...demo.expectedOutcomes.map((k) => (k === 'other' && demo.expectedOutcomeOther ? demo.expectedOutcomeOther : t(`demos.outcome.${k}`))), ...demo.customOutcomes.map((o) => o.label)]
}

export function DemoOverviewTab({ demo, onTab }: { demo: DemoDetail; onTab: (tab: DemoTab) => void }) {
  const { t, i18n } = useTranslation()
  const outcomes = useExpectedOutcomes(demo)
  const timeCut = demo.plan.cut.filter((c) => c.reason === 'time')
  // The plan's steps under their use cases (v1.567.0); with none named, the list is as it was.
  const stepGroups = groupStepsByUseCase(demo.plan.steps, demo.useCases)
  const grouped = hasNamedGroup(stepGroups)
  const facts: { icon: Icon; label: string; value: string }[] = [
    { icon: CalendarClock, label: t('demos.sheet.when'), value: demo.scheduledStart ? formatDemoTime(demo.scheduledStart, i18n.language) : t('demos.no_time') },
    { icon: Clock, label: t('demos.sheet.length'), value: demo.meetingMinutes === null ? t('demos.no_length') : t('demos.minutes', { count: demo.meetingMinutes }) },
    ...(demo.meeting ? [{ icon: CalendarCheck, label: t('demos.meeting.fact'), value: t(demo.meeting.block ? 'demos.meeting.fact_block' : 'demos.meeting.fact_meeting') }] : []),
    ...(demo.subtypeName ? [{ icon: MonitorPlay, label: t('demos.form.field_subtype'), value: demo.subtypeName }] : []),
    { icon: Flame, label: t('demos.form.field_pain'), value: demo.painLabel ?? t('demos.sheet.not_set') },
    { icon: Target, label: t('demos.form.field_outcomes'), value: outcomes.join('; ') || t('demos.sheet.not_set') },
    // Influenced Pipeline while the deal is open, Impacted ACV once won, Lost ACV once lost (src/shared/stageOutcomes.ts).
    ...(demo.pipeline ? [{ icon: TrendingUp, label: t(`demos.overview.acv_${demo.pipeline.stage}`), value: formatDemoAcv(demo.pipeline.acv, i18n.language) }] : []),
    { icon: User, label: t('demos.sheet.owner'), value: demo.ownerName },
  ]
  return (
    <div className="flex flex-col gap-3">
      <section className={CARD}>
        <CardBar>
          <h3 className={SECTION_TITLE}><ClosedCaption className={ACCENT} />{t('demos.overview.details_title')}</h3>
        </CardBar>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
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
      </section>

      <DemoPeopleCard demo={demo} />

      <DemoBriefCard demo={demo} />

      <section className={CARD}>
        <CardBar>
          <h3 className={SECTION_TITLE}><ListChecks className={ACCENT} />{t('demos.overview.plan_title')}</h3>
        </CardBar>
        {demo.plan.steps.length === 0 ? (
          <div className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('demos.form.plan_no_steps')}</div>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-1">
              <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.plan.steps_minutes', { count: demo.plan.steps.length, minutes: demo.plan.plannedMinutes })}</span>
              {demo.plan.meetingMinutes !== null && <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.plan.reserve', { minutes: demo.plan.reserveMinutes })}</span>}
              {timeCut.length > 0 && <span className={WARN_PILL}><Scissors className="h-3 w-3" />{t('demos.plan.cut_count', { count: timeCut.length })}</span>}
              <ScriptPlanPills plan={demo.plan} />
            </div>
            <div className="flex flex-col gap-3">
              {stepGroups.map((g) => (
                <div key={g.steps[0]!.id}>
                  {grouped && <UseCaseGroupHead useCase={g.useCase} className="mb-1" />}
                  <ol className={cn('flex flex-col divide-y divide-gray-100 dark:divide-gray-700', grouped && 'pl-5')}>
                    {g.steps.map((s, j) => (
                      <li key={s.id} className="flex items-center gap-2 py-1.5">
                        <DynamicIcon name={s.icon} className="h-4 w-4 shrink-0" style={s.iconColor ? { color: s.iconColor } : undefined} />
                        <span className={cn(BODY, 'min-w-0 flex-1 break-words')}>{g.start + j + 1}. {s.title}</span>
                        <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{t('demos.minutes', { count: s.durationMinutes })}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
            <ScriptLeftOut plan={demo.plan} className="mt-3" />
            <div className="mt-3">
              <Button size="sm" variant="outline" onClick={() => onTab('runsheet')}><ListChecks className="h-3.5 w-3.5" />{t('demos.overview.open_run_sheet')}</Button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

function Check({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
      {done
        ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-gray-300 dark:text-gray-600" />}
      <span className="min-w-0 break-words">{children}</span>
    </li>
  )
}

/** Before, during and after the meeting: what is in place at each point. */
export function DemoLifecycleTab({ demo, onTab }: { demo: DemoDetail; onTab: (tab: DemoTab) => void }) {
  const { t, i18n } = useTranslation()
  const outcomes = useExpectedOutcomes(demo)
  const closed = demo.status === 'completed' || demo.status === 'abandoned'
  const phase = closed ? 'review' : demoPhase(demo.scheduledStart, demo.meetingMinutes)
  const progress = followUpProgress(demo.followUps)
  const column = (key: 'plan' | 'start' | 'review', icon: Icon, title: string, hint: string, items: ReactNode, action: ReactNode) => (
    <section className={cn(CARD, 'flex flex-col gap-3', phase === key && 'border-indigo-300 ring-1 ring-indigo-200 dark:border-indigo-700 dark:ring-indigo-900')}>
      <CardBar className="mb-0">
        <h3 className="flex w-full items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          {(() => { const I = icon; return <I className={ACCENT} /> })()}{title}
          {phase === key && <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white"><PlayCircle className="h-3 w-3" />{t('demos.lifecycle.now')}</span>}
        </h3>
        <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>
      </CardBar>
      <ul className="flex flex-col gap-1.5">{items}</ul>
      <div className="mt-auto">{action}</div>
    </section>
  )
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      {column('plan', CalendarClock, t('demos.lifecycle.before'), t('demos.lifecycle.before_hint'), (
        <>
          <Check done={demo.products.length > 0}>{t('demos.lifecycle.products', { count: demo.products.length })}</Check>
          <Check done={demo.roles.length > 0}>{t('demos.lifecycle.roles', { count: demo.roles.length })}</Check>
          <Check done={demo.painLabel !== null}>{demo.painLabel ? t('demos.lifecycle.pain', { pain: demo.painLabel }) : t('demos.lifecycle.pain_none')}</Check>
          <Check done={outcomes.length > 0}>{outcomes.length > 0 ? t('demos.lifecycle.expects', { outcomes: outcomes.join('; ') }) : t('demos.lifecycle.expects_none')}</Check>
          <Check done={demo.notes.trim() !== '' || demo.attachedNotes.length > 0}>{t('demos.lifecycle.notes', { count: demo.attachedNotes.length + (demo.notes.trim() ? 1 : 0) })}</Check>
        </>
      ), demo.isOwner && demo.status === 'planned'
        ? <Link to={`/demos/${demo.id}/edit`} className={buttonVariants({ variant: 'outline', size: 'sm' })}><Pencil className="h-3.5 w-3.5" />{t('demos.lifecycle.edit_plan')}</Link>
        : null)}
      {column('start', PlayCircle, t('demos.lifecycle.during'), t('demos.lifecycle.during_hint'), (
        <>
          <Check done={demo.scheduledStart !== null}>{demo.scheduledStart ? formatDemoTime(demo.scheduledStart, i18n.language) : t('demos.no_time')}</Check>
          <Check done={demo.plan.steps.length > 0}>{t('demos.plan.steps_minutes', { count: demo.plan.steps.length, minutes: demo.plan.plannedMinutes })}</Check>
          <Check done={demo.discovery.length > 0}>{t('demos.lifecycle.discovery', { count: demo.discovery.length })}</Check>
          <Check done={demo.objections.length > 0}>{t('demos.lifecycle.objections', { count: demo.objections.length })}</Check>
          <Check done={demo.competitors.length > 0}>{t('demos.lifecycle.competitors', { count: demo.competitors.length })}</Check>
        </>
      ), <Button size="sm" variant="outline" onClick={() => onTab('runsheet')}><ListChecks className="h-3.5 w-3.5" />{t('demos.overview.open_run_sheet')}</Button>)}
      {column('review', ClipboardCheck, t('demos.lifecycle.after'), t('demos.lifecycle.after_hint'), (
        <>
          <Check done={demo.disposition !== null}>{demo.disposition ? t('demos.lifecycle.outcome', { outcome: demoReviewLine(demo, t) }) : t('demos.lifecycle.outcome_none')}</Check>
          <Check done={demo.nextStep !== null}>{demo.nextStep ? t('demos.lifecycle.next_step', { step: reviewPickText(demo.nextStep, t) }) : t('demos.lifecycle.next_step_none')}</Check>
          <Check done={progress.total > 0 && progress.done === progress.total}>{t('demos.lifecycle.follow_ups', progress)}</Check>
        </>
      ), <Button size="sm" variant="outline" onClick={() => onTab('review')}><ClipboardCheck className="h-3.5 w-3.5" />{t('demos.lifecycle.open_review')}</Button>)}
    </div>
  )
}

/** The Project on the activity the demo was planned from. */
function ProjectCard({ project: p, showRecord }: { project: DemoProjectItem; showRecord: boolean }) {
  const { t, i18n } = useTranslation()
  const rows: { label: string; value: string | null }[] = [
    { label: t('demos.projects.status'), value: p.status },
    { label: t('demos.projects.type'), value: p.type },
    ...(p.stage ? [{ label: t('demos.projects.stage'), value: p.stage }] : []),
    { label: t('demos.projects.start'), value: p.startDate ? formatDemoDay(p.startDate, i18n.language) : null },
    { label: t('demos.projects.end'), value: p.endDate ? formatDemoDay(p.endDate, i18n.language) : null },
    { label: t('demos.projects.primary_engineer'), value: p.primaryEngineer },
    ...(showRecord ? [{ label: t('demos.projects.record'), value: p.opportunityName }] : []),
  ]
  return (
    <li className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
      <div className="flex flex-wrap items-center gap-2">
        <FlaskConical className={ACCENT} />
        <span className="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{p.name || t('demos.sheet.not_set')}</span>
        {p.missing && <span className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('demos.projects.missing')}</span>}
        {p.url && (
          <a href={p.url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-indigo-600 hover:underline dark:text-indigo-400">
            <ExternalLink className="h-3.5 w-3.5" />{t('demos.projects.open_criteriaiq')}
          </a>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
        {rows.map((r) => (
          <div key={r.label} className="min-w-0">
            <dt className={LABEL}>{r.label}</dt>
            <dd className={cn(BODY, 'break-words')}>{r.value ?? t('demos.sheet.not_set')}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {t('demos.projects.activity_summary', {
          count: p.activities,
          hours: p.hours.toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
          date: formatDemoDay(p.lastActivity.slice(0, 10), i18n.language),
        })}
      </p>
    </li>
  )
}

/**
 * Projects for the demo's record and, folded, the earlier ones on its account
 * (src/shared/demoProjects.ts). A demo never links a Project itself, and one
 * planned on its own has no record to look Projects up on.
 */
export function DemoProjectsTab({ demo, projects }: { demo: DemoDetail; projects: DemoProjects | null }) {
  const { t } = useTranslation()
  const [accountOpen, setAccountOpen] = useState(false)
  if (!demo.activityId) return <Empty icon={FlaskConical} title={t('demos.projects.empty')} hint={t('demos.projects.no_activity_hint')} />
  if (!projects) return <div className="flex justify-center p-10"><Spinner /></div>
  if (!projects.opportunity && !projects.account) return <Empty icon={FlaskConical} title={t('demos.projects.empty')} hint={t('demos.projects.no_record_hint')} />
  if (projects.onOpportunity.length === 0 && projects.onAccount.length === 0) return <Empty icon={FlaskConical} title={t('demos.projects.empty')} hint={t('demos.projects.empty_hint')} />
  // With no Opportunity the demo's record is the Account itself.
  const record = projects.opportunity ?? projects.account
  const RecordIcon = projects.opportunity ? Target : Building2
  const COUNT = 'rounded-full bg-gray-100 px-1.5 py-0.5 text-xs font-normal text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  return (
    <div className="flex flex-col gap-3">
      <section className={CARD}>
        <CardBar>
          <h3 className={SECTION_TITLE}>
            <RecordIcon className={ACCENT} />
            <span className="min-w-0 break-words">{t('demos.projects.on_record_title', { name: record?.name ?? '' })}</span>
            <span className={COUNT}>{projects.onOpportunity.length}</span>
          </h3>
        </CardBar>
        {projects.onOpportunity.length === 0
          ? <p className={MUTED}>{t('demos.projects.on_record_empty')}</p>
          : <ul className="flex flex-col gap-2">{projects.onOpportunity.map((p) => <ProjectCard key={p.key} project={p} showRecord={false} />)}</ul>}
      </section>
      {projects.account && projects.onAccount.length > 0 && (
        <section className={CARD}>
          <CardBar active={accountOpen} className={accountOpen ? undefined : '-mb-4'}>
            <button type="button" onClick={() => setAccountOpen((v) => !v)} aria-expanded={accountOpen} className={cn(SECTION_TITLE, 'w-full text-left')}>
              {accountOpen ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />}
              <Building2 className={ACCENT} />
              <span className="min-w-0 break-words">{t('demos.projects.account_title', { name: projects.account.name })}</span>
              <span className={COUNT}>{projects.onAccount.length}</span>
            </button>
          </CardBar>
          {accountOpen && <ul className="flex flex-col gap-2">{projects.onAccount.map((p) => <ProjectCard key={p.key} project={p} showRecord />)}</ul>}
        </section>
      )}
      <p className="text-xs text-gray-500 dark:text-gray-400">{t('demos.projects.source_hint')}</p>
    </div>
  )
}

type HistoryMode = 'opportunity' | 'account'

function HistoryRow({ activity: a, hrefFor }: { activity: DemoHistoryActivity; hrefFor: (id: string) => string }) {
  const { t, i18n } = useTranslation()
  const body = (
    <>
      <span className="flex flex-wrap items-center gap-2">
        {getIconComponent(a.typeIcon)
          ? <DynamicIcon name={a.typeIcon} className="h-4 w-4 shrink-0" style={a.typeColor ? { color: a.typeColor } : undefined} />
          : <CalendarClock className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />}
        <span className="inline-flex min-w-0 items-center gap-1 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">
          {a.title === null && <Lock className="h-3.5 w-3.5 shrink-0 text-gray-400" />}{a.title ?? t('private_meeting.title')}
        </span>
        <span className={MUTED_PILL}><Tag className="h-3 w-3" />{a.typeName}</span>
        {a.isCurrent
          ? <span className={INFO_PILL}><MapPin className="h-3 w-3" />{t('demos.history.this_demo')}</span>
          : a.demoId && <span className={INFO_PILL}><Presentation className="h-3 w-3" />{t('demos.history.has_demo')}</span>}
      </span>
      <span className="text-xs text-gray-500 dark:text-gray-400">
        {formatDemoTime(a.start, i18n.language)} · {a.ownerName} · {t('demos.metrics.hours_value', { hours: a.effortHours.toLocaleString(i18n.language, { maximumFractionDigits: 2 }) })}
      </span>
    </>
  )
  const box = 'flex flex-col gap-1 rounded-md border border-gray-200 p-2.5 dark:border-gray-700'
  const linked = cn(box, 'transition-colors hover:border-indigo-300 dark:hover:border-indigo-600')
  // Another demo opens that demo; the caller's own activity opens in the weekly view.
  if (a.demoId && !a.isCurrent) return <Link to={hrefFor(a.demoId)} className={linked}>{body}</Link>
  if (a.isOwner) return <Link to={`/?openActivityId=${a.id}&startDate=${localDay(a.start)}`} className={linked}>{body}</Link>
  return <div className={cn(box, a.isCurrent && 'border-indigo-200 bg-indigo-50/50 dark:border-indigo-800 dark:bg-indigo-950/30')}>{body}</div>
}

function HistoryGroup({ group, foldable, hrefFor }: { group: DemoHistoryGroup; foldable: boolean; hrefFor: (id: string) => string }) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(true)
  const Kind = group.kind === 'opportunity' ? Target : Building2
  const head = (
    <>
      {foldable && (open ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />)}
      <Kind className={ACCENT} />
      <span className="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{group.name || t('demos.sheet.not_set')}</span>
      {group.kind === 'account' && <span className={MUTED_PILL}><Building2 className="h-3 w-3" />{t('demos.history.account_direct')}</span>}
      {group.isCurrent && <span className={INFO_PILL}><MapPin className="h-3 w-3" />{t('demos.history.this_demo')}</span>}
      {group.stage && <span className={MUTED_PILL}><Flag className="h-3 w-3" />{group.stage}</span>}
      <span className="ml-auto shrink-0 text-xs font-normal text-gray-500 dark:text-gray-400">
        {t('demos.history.group_summary', { count: group.activities.length, hours: group.hours.toLocaleString(i18n.language, { maximumFractionDigits: 1 }) })}
      </span>
    </>
  )
  return (
    <div className="rounded-md border border-gray-200 dark:border-gray-700">
      {foldable
        ? <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left">{head}</button>
        : <div className="flex flex-wrap items-center gap-2 px-3 py-2">{head}</div>}
      {(open || !foldable) && (
        <ul className="flex flex-col gap-2 border-t border-gray-200 p-2 dark:border-gray-700">
          {group.activities.map((a) => <li key={a.id}><HistoryRow activity={a} hrefFor={hrefFor} /></li>)}
        </ul>
      )}
    </div>
  )
}

/**
 * The activities ImpactIQ knows for this demo's Opportunity, or for all of
 * its Account with each Opportunity as a group that folds.
 */
export function DemoHistoryTab({ history, hrefFor }: { history: DemoHistory | null; hrefFor: (id: string) => string }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const [picked, setPicked] = useState<HistoryMode>('opportunity')
  if (!history) return <div className="flex justify-center p-10"><Spinner /></div>
  if (history.groups.length === 0) return <Empty icon={History} title={t('demos.history.empty')} hint={t('demos.history.empty_hint')} />
  // Both views only make sense when the demo is on an Opportunity that has an Account.
  const canSwitch = !!history.opportunity && !!history.account
  const mode: HistoryMode = canSwitch ? picked : history.opportunity ? 'opportunity' : 'account'
  const groups = mode === 'opportunity' ? history.groups.filter((g) => g.isCurrent) : history.groups
  const opportunity = t('sf.opportunity', { context: crmCtx })
  const account = t('sf.account', { context: crmCtx })
  const option = (key: HistoryMode, IconC: Icon, label: string, hint: string) => (
    <button
      type="button" onClick={() => setPicked(key)} aria-pressed={mode === key} title={hint}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors',
        mode === key
          ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
          : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700',
      )}
    >
      <IconC className="h-3.5 w-3.5" />{label}
    </button>
  )
  return (
    <section className={CARD}>
      <CardBar>
        <h3 className={cn(SECTION_TITLE, 'flex-1')}>
          <History className={ACCENT} />
          <span className="min-w-0 break-words">{mode === 'opportunity' ? `${opportunity}: ${history.opportunity?.name ?? ''}` : `${account}: ${history.account?.name ?? ''}`}</span>
        </h3>
        {canSwitch && (
          <span className="inline-flex gap-1">
            {option('opportunity', Target, opportunity, t('demos.history.mode_one_hint'))}
            {option('account', Building2, account, t('demos.history.mode_all_hint'))}
          </span>
        )}
      </CardBar>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t(mode === 'opportunity' ? 'demos.history.mode_one_hint' : 'demos.history.mode_all_hint')}</p>
      <div className="flex flex-col gap-2">
        {groups.map((g, i) => <HistoryGroup key={`${mode}-${i}`} group={g} foldable={mode === 'account'} hrefFor={hrefFor} />)}
      </div>
    </section>
  )
}

/** Prep notes and the My Notes notes attached to the demo. */
export function DemoNotesTab({ demo }: { demo: DemoDetail }) {
  const { t } = useTranslation()
  if (!demo.notes.trim() && demo.attachedNotes.length === 0) {
    return <Empty icon={StickyNote} title={t('demos.notes_tab.empty')} hint={demo.isOwner && demo.status === 'planned' ? t('demos.notes_tab.empty_hint') : undefined} />
  }
  return (
    <div className="flex flex-col gap-3">
      {demo.notes.trim() && (
        <section className={CARD}>
          <CardBar>
            <h3 className={SECTION_TITLE}><StickyNote className={ACCENT} />{t('demos.form.field_notes')}</h3>
          </CardBar>
          <p className={cn(BODY, 'whitespace-pre-wrap break-words')}>{demo.notes}</p>
        </section>
      )}
      {demo.attachedNotes.length > 0 && (
        <section className={CARD}>
          <CardBar>
            <h3 className={SECTION_TITLE}><StickyNote className={ACCENT} />{t('demos.notes.field')}</h3>
          </CardBar>
          <ul className="flex flex-col gap-2">
            {demo.attachedNotes.map((n) => (
              <li key={n.id} className="rounded-md border border-gray-200 p-2.5 dark:border-gray-700">
                <NoteTitle note={n} />
                <MarkdownProse className={cn(BODY, 'mt-1 break-words')}>{n.body}</MarkdownProse>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
