import { useState, type ComponentType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle, BookOpenText, Briefcase, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clock, Cpu, Flame, Gem, Goal, HelpCircle, Info, LifeBuoy, ListChecks, MessageCircleQuestion, MessagesSquare,
  Scissors, ShieldQuestion, Swords, Target, User, Users, UsersRound,
  BadgeCheck, Handshake, Presentation,
} from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { ScriptLeftOut, ScriptPlanPills, scriptLeftOut } from './DemoScriptMarks.js'
import { cn } from '../../lib/utils.js'
import { groupOpenQuestions, type DemoCompetitorCard, type DemoDiscoveryQuestion, type DemoObjection, type DemoRescueAnswer, type DemoRole, type DiscoveryImpactType } from '../../../shared/demoContent.js'
import type { DemoDetail, DemoProductRef } from '../../../shared/demoRecord.js'
import type { DemoStep } from '../../../shared/demoSteps.js'
import type { DemoLibraryOpenQuestion, DemoLibraryStory, DemoLibraryUseCase, DemoLibraryValueStatement } from '../../../shared/demoLibrary.js'
import { STORY_FIELDS, VALUE_KINDS, groupByHeading, valueStatementsByKind, type ValueKind } from '../../../shared/demoScriptLibrary.js'
import { groupStepsByUseCase, hasNamedGroup, useCaseTime, type DemoPlanUseCase } from '../../../shared/demoUseCases.js'
import { UseCaseGroupHead } from './UseCaseGroupHead.js'
import { MarkdownProse } from '../ui/markdown-prose.js'
import { NoteTitle } from './DemoNotePicker.js'
import { PersonaProfiles } from './PersonaProfiles.js'
import { useInternalRoleLabel } from './DemoPeopleCard.js'
import { demoCustomerSide, demoInternalPeople, effectivePresenters } from '../../../shared/demoPeople.js'
import { CARD, MUTED_PILL, OK_PILL, ProductPill, WARN_PILL, formatDemoTime } from './demoUi.js'

// One demo's run sheet (the Run sheet tab of the Demos page): the steps that
// fit the meeting and the content to prepare from. Prints as a page to take
// along; the card with the meeting's facts shows only on paper, since the page
// has them on Overview. Every section folds, and so does each step; paper
// always gets everything, folded or not. A bar of icons on top jumps to a
// section (the sheet can be long) and folds or opens all of them at once.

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

/** Open questions to ask aloud after showing something, listed under their headings. Shared with the presenter view. */
export function OpenQuestionGroups({ groups, className }: { groups: readonly { label: string; items: readonly DemoDiscoveryQuestion[] }[]; className?: string | undefined }) {
  const { t } = useTranslation()
  if (groups.length === 0) return null
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <p className={LABEL}>{t('demos.sheet.open_questions')}</p>
      {groups.map((g) => (
        <div key={g.label} className="break-inside-avoid">
          {g.label && <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{g.label}</p>}
          <ul className="mt-1 flex flex-col gap-1">
            {g.items.map((q) => (
              <li key={q.id} className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                <MessageCircleQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
                <span><span className="italic">{q.question}</span>{q.hint && <span className="block text-xs text-gray-500 dark:text-gray-400">{q.hint}</span>}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

export const VALUE_KIND_ICON: Record<ValueKind, ComponentType<{ className?: string }>> = { business: Briefcase, technology: Cpu }

type SectionKey = 'personas' | 'useCases' | 'value' | 'steps' | 'stories' | 'engage' | 'discovery' | 'closing' | 'objections' | 'competitors' | 'rescue'
const sectionDomId = (key: SectionKey) => `demo-sheet-${key}`
const ICON_BUTTON = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-600 transition-colors hover:bg-gray-100 hover:text-indigo-700 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-indigo-300'

/** A run sheet card that folds from its title. */
function Section({ id, icon: Icon, title, open, onToggle, actions, className, children }: {
  id: string; icon: ComponentType<{ className?: string }>; title: string; open: boolean; onToggle: () => void; actions?: ReactNode; className?: string; children: ReactNode
}) {
  return (
    <section id={id} className={cn(CARD, 'scroll-mt-12', className)}>
      <CardBar active={open} className={open ? 'mb-0' : '-mb-4 print:mb-0'}>
        <button type="button" onClick={onToggle} aria-expanded={open} className={cn(SECTION_TITLE, 'min-w-0 flex-1 text-left')}>
          {open ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 print:hidden" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400 print:hidden" />}
          <Icon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />{title}
        </button>
        {open && actions}
      </CardBar>
      <div className={cn('mt-3', !open && FOLDED)}>{children}</div>
    </section>
  )
}

/** What the sections show: a planned demo's fitted steps, or everything a product has (the Demo Library). */
export interface DemoSheetContent {
  products: Pick<DemoProductRef, 'id' | 'name'>[]
  steps: DemoStep[]
  discovery: DemoDiscoveryQuestion[]
  closingQuestions: { productId: string; productName: string; question: string }[]
  objections: DemoObjection[]
  competitors: DemoCompetitorCard[]
  /** The profiles of the Demo Personas on the call (v1.540.0); only a planned demo has them. */
  personas?: DemoRole[]
  /** Rescue Me answers; only the Demo Library lists them. */
  rescue?: Pick<DemoRescueAnswer, 'id' | 'question' | 'answer'>[]
  /** Use cases (v1.547.0): the demo told goal first; only the Demo Library lists them. */
  useCases?: DemoLibraryUseCase[]
  /** The use cases the steps belong to (v1.567.0): the steps are listed under them. The Demo Library's own `useCases` are used when this is left out. */
  stepUseCases?: readonly Pick<DemoPlanUseCase, 'id' | 'title' | 'goal'>[]
  /** Script libraries (v1.543.0); only the Demo Library lists them. */
  valueStatements?: DemoLibraryValueStatement[]
  stories?: DemoLibraryStory[]
  openQuestions?: DemoLibraryOpenQuestion[]
}

/**
 * The folding sections of a run sheet under a bar of jump icons. `stepsHead`
 * and `stepsFoot` go above and below the steps (a plan's pills and what was cut);
 * `emptySteps` replaces the line shown when there is no step; null leaves the
 * steps section out instead (a library search that found no step).
 */
export function DemoSheetSections({ content, stepsHead, stepsFoot, emptySteps }: { content: DemoSheetContent; stepsHead?: ReactNode; stepsFoot?: ReactNode; emptySteps?: string | null }) {
  const { t } = useTranslation()
  const productName = new Map(content.products.map((p) => [p.id, p.name]))
  // Questions with answers to pick from, then the open ones to ask aloud, under their headings (v1.541.0).
  const choiceQuestions = content.discovery.filter((q) => q.kind !== 'open')
  const openGroups = groupOpenQuestions(content.discovery)
  const several = content.products.length > 1
  const rescue = content.rescue ?? []
  const personas = content.personas ?? []
  const values = content.valueStatements ?? []
  const valuesByKind = valueStatementsByKind(values)
  const stories = content.stories ?? []
  const useCases = content.useCases ?? []
  const stepGroups = groupStepsByUseCase(content.steps, content.stepUseCases ?? useCases)
  const groupedSteps = hasNamedGroup(stepGroups)
  const engage = groupByHeading(content.openQuestions ?? [])
  // Steps the reader has folded, by id.
  const [foldedSteps, setFoldedSteps] = useState<ReadonlySet<string>>(new Set())
  // Sections the reader has folded.
  const [foldedSections, setFoldedSections] = useState<ReadonlySet<SectionKey>>(new Set())
  const toggleStep = (id: string) => setFoldedSteps((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const allFolded = content.steps.length > 0 && content.steps.every((x) => foldedSteps.has(x.id))
  const showSteps = content.steps.length > 0 || emptySteps !== null
  // The sections this demo has, in page order: the bar on top lists the same ones.
  const sections: { key: SectionKey; icon: ComponentType<{ className?: string }>; title: string }[] = [
    ...(personas.length > 0 ? [{ key: 'personas' as const, icon: UsersRound, title: t('demos.sheet.personas_title') }] : []),
    ...(useCases.length > 0 ? [{ key: 'useCases' as const, icon: Goal, title: t('demos.sheet.use_cases_title') }] : []),
    ...(values.length > 0 ? [{ key: 'value' as const, icon: Gem, title: t('demos.sheet.value_title') }] : []),
    ...(showSteps ? [{ key: 'steps' as const, icon: ListChecks, title: t('demos.sheet.steps_title') }] : []),
    ...(stories.length > 0 ? [{ key: 'stories' as const, icon: BookOpenText, title: t('demos.sheet.stories_title') }] : []),
    ...(engage.length > 0 ? [{ key: 'engage' as const, icon: MessagesSquare, title: t('demos.sheet.engage_title') }] : []),
    ...(content.discovery.length > 0 ? [{ key: 'discovery' as const, icon: MessageCircleQuestion, title: t('demos.sheet.discovery_title') }] : []),
    ...(content.closingQuestions.length > 0 ? [{ key: 'closing' as const, icon: Target, title: t('demos.sheet.closing_title') }] : []),
    ...(content.objections.length > 0 ? [{ key: 'objections' as const, icon: ShieldQuestion, title: t('demos.sheet.objections_title') }] : []),
    ...(content.competitors.length > 0 ? [{ key: 'competitors' as const, icon: Swords, title: t('demos.sheet.competitors_title') }] : []),
    ...(rescue.length > 0 ? [{ key: 'rescue' as const, icon: LifeBuoy, title: t('demos.library.rescue_title') }] : []),
  ]
  const allSectionsFolded = sections.every((x) => foldedSections.has(x.key))
  const toggleSection = (key: SectionKey) => setFoldedSections((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const sectionProps = (key: SectionKey) => ({ id: sectionDomId(key), open: !foldedSections.has(key), onToggle: () => toggleSection(key) })
  // Opens the section if it is folded, then scrolls to it once it has its full height.
  const jumpTo = (key: SectionKey) => {
    setFoldedSections((prev) => { if (!prev.has(key)) return prev; const next = new Set(prev); next.delete(key); return next })
    window.requestAnimationFrame(() => document.getElementById(sectionDomId(key))?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const sectionsLabel = t(allSectionsFolded ? 'demos.sheet.expand_sections' : 'demos.sheet.collapse_sections')
  const stepsLabel = t(allFolded ? 'demos.sheet.expand_all' : 'demos.sheet.collapse_all')

  return (
    <>
      <nav aria-label={t('demos.sheet.jump_label')} className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 shadow-sm dark:border-gray-700 dark:bg-gray-800 print:hidden">
        {sections.map((x) => {
          const label = t('demos.sheet.jump_to', { section: x.title })
          return (
            <button key={x.key} type="button" onClick={() => jumpTo(x.key)} title={label} aria-label={label} className={ICON_BUTTON}>
              <x.icon className="h-4 w-4" />
            </button>
          )
        })}
        <button
          type="button" title={sectionsLabel} aria-label={sectionsLabel} className={cn(ICON_BUTTON, 'ml-auto')}
          onClick={() => setFoldedSections(allSectionsFolded ? new Set() : new Set(sections.map((x) => x.key)))}
        >
          {allSectionsFolded ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
        </button>
      </nav>

      {personas.length > 0 && (
        <Section {...sectionProps('personas')} icon={UsersRound} title={t('demos.sheet.personas_title')}>
          <PersonaProfiles personas={personas} collapsible />
        </Section>
      )}

      {useCases.length > 0 && (
        <Section {...sectionProps('useCases')} icon={Goal} title={t('demos.sheet.use_cases_title')}>
          <ol className="flex flex-col gap-3">
            {useCases.map((u, i) => {
              const time = useCaseTime(u.id, content.steps)
              const outcomes = [...u.outcomeKeys.map((k) => t(`demos.outcome.${k}`)), ...u.outcomeLabels]
              const picked = <T extends { id: string }>(ids: readonly string[], list: readonly T[]): T[] => ids.flatMap((id) => list.filter((x) => x.id === id))
              const parts: { key: string; icon: ComponentType<{ className?: string }>; lines: string[] }[] = [
                { key: 'value', icon: Gem, lines: picked(u.valueIds, values).map((v) => v.statement) },
                { key: 'show', icon: ListChecks, lines: content.steps.filter((x) => x.useCaseId === u.id).map((x) => `${x.title} · ${t('demos.minutes', { count: x.durationMinutes })}`) },
                { key: 'story', icon: BookOpenText, lines: picked(u.storyIds, stories).map((x) => x.title) },
                { key: 'engage', icon: MessagesSquare, lines: picked(u.questionIds, content.openQuestions ?? []).map((q) => q.question) },
              ].filter((part) => part.lines.length > 0)
              return (
                <li key={u.id} className="break-inside-avoid rounded-md border border-gray-200 p-3 dark:border-gray-700">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{i + 1}. {u.title}</span>
                    {time.steps > 0 && <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.minutes', { count: time.totalMinutes })}</span>}
                  </div>
                  {u.goal && (
                    <div className="mt-2">
                      <p className={cn(LABEL, 'flex items-center gap-1.5')}><Goal className="h-3.5 w-3.5" />{t('demos.use_case.goal')}</p>
                      <p className={cn(BODY, 'mt-1 whitespace-pre-wrap')}>{u.goal}</p>
                    </div>
                  )}
                  {outcomes.length > 0 && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.use_case.outcomes', { list: outcomes.join(' · ') })}</p>}
                  {u.successSignal && (
                    <div className="mt-2">
                      <p className={LABEL}>{t('demos.use_case.success')}</p>
                      <p className={cn(BODY, 'mt-1 italic')}>{u.successSignal}</p>
                    </div>
                  )}
                  {parts.map((part) => (
                    <div key={part.key} className="mt-2">
                      <p className={cn(LABEL, 'flex items-center gap-1.5')}><part.icon className="h-3.5 w-3.5" />{t(`demos.use_case.${part.key}`)}</p>
                      <ul className={cn(BODY, 'mt-1 list-disc space-y-1 pl-5')}>{part.lines.map((line, j) => <li key={j}>{line}</li>)}</ul>
                    </div>
                  ))}
                </li>
              )
            })}
          </ol>
        </Section>
      )}

      {values.length > 0 && (
        <Section {...sectionProps('value')} icon={Gem} title={t('demos.sheet.value_title')}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {VALUE_KINDS.filter((kind) => valuesByKind[kind].length > 0).map((kind) => {
              const KindIcon = VALUE_KIND_ICON[kind]
              return (
                <div key={kind} className="break-inside-avoid">
                  <p className={cn(LABEL, 'flex items-center gap-1.5')}><KindIcon className="h-3.5 w-3.5" />{t(`demos.value_kind.${kind}`)}</p>
                  <ul className="mt-1.5 flex flex-col gap-2">
                    {valuesByKind[kind].map((v) => {
                      const ties = [...v.painLabels, ...v.outcomeKeys.map((k) => t(`demos.outcome.${k}`)), ...v.outcomeLabels]
                      return (
                        <li key={v.id} className={BODY}>
                          {v.statement}
                          {ties.length > 0 && <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">{ties.join(' · ')}</span>}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </div>
        </Section>
      )}

      {showSteps && (
      <Section
        {...sectionProps('steps')} icon={ListChecks} title={t('demos.sheet.steps_title')}
        actions={content.steps.length > 1 && (
          <button
            type="button" title={stepsLabel} aria-label={stepsLabel} className={cn(ICON_BUTTON, 'print:hidden')}
            onClick={() => setFoldedSteps(allFolded ? new Set() : new Set(content.steps.map((x) => x.id)))}
          >
            {allFolded ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
          </button>
        )}
      >
        {content.steps.length === 0 ? (
          <div className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{emptySteps ?? t('demos.form.plan_no_steps')}</div>
        ) : (
          <>
            {stepsHead}
            <div className="flex flex-col gap-4">
              {stepGroups.map((g) => (
                <div key={g.steps[0]!.id}>
                  {groupedSteps && <UseCaseGroupHead useCase={g.useCase} className="mb-2 break-after-avoid" />}
                  <ol className="flex flex-col gap-3">
                    {g.steps.map((s, j) => (
                <li key={s.id} className="break-inside-avoid rounded-md border border-gray-200 p-3 dark:border-gray-700">
                  <button type="button" onClick={() => toggleStep(s.id)} aria-expanded={!foldedSteps.has(s.id)} className="flex w-full flex-wrap items-center gap-2 text-left">
                    {foldedSteps.has(s.id) ? <ChevronRight className="h-4 w-4 shrink-0 text-gray-400 print:hidden" /> : <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 print:hidden" />}
                    <DynamicIcon name={s.icon} className="h-4 w-4 shrink-0" style={s.iconColor ? { color: s.iconColor } : undefined} />
                    <span className="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{g.start + j + 1}. {s.title}</span>
                    <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.minutes', { count: s.durationMinutes })}</span>
                    {s.optional && <span className={MUTED_PILL}><HelpCircle className="h-3 w-3" />{t('admin.demo_steps.optional')}</span>}
                    {several && <span className="text-xs text-gray-500 dark:text-gray-400">{s.productId === null ? t('demos.all_products') : productName.get(s.productId)}</span>}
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
                </div>
              ))}
            </div>
            {stepsFoot}
          </>
        )}
      </Section>
      )}

      {stories.length > 0 && (
        <Section {...sectionProps('stories')} icon={BookOpenText} title={t('demos.sheet.stories_title')}>
          <div className="flex flex-col gap-4">
            {stories.map((story) => (
              <article key={story.id} className="break-inside-avoid">
                <h4 className={cn(BODY, 'font-medium')}>{story.title}</h4>
                <dl className="mt-1 flex flex-col gap-1.5">
                  {STORY_FIELDS.filter((f) => story[f].trim() !== '').map((f) => (
                    <div key={f}>
                      <dt className={LABEL}>{t(`demos.story.${f}`)}</dt>
                      <dd className="whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{story[f]}</dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        </Section>
      )}

      {engage.length > 0 && (
        <Section {...sectionProps('engage')} icon={MessagesSquare} title={t('demos.sheet.engage_title')}>
          <div className="flex flex-col gap-3">
            {engage.map((g) => (
              <div key={g.label} className="break-inside-avoid">
                {g.label && <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{g.label}</p>}
                <ul className="mt-1 flex flex-col gap-1">
                  {g.items.map((q) => (
                    <li key={q.id} className="flex items-start gap-2 text-sm italic text-gray-800 dark:text-gray-200">
                      <MessagesSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />{q.question}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      )}

      {content.discovery.length > 0 && (
        <Section {...sectionProps('discovery')} icon={MessageCircleQuestion} title={t('demos.sheet.discovery_title')}>
          {choiceQuestions.length > 0 && (
          <ul className="flex flex-col gap-3">
            {choiceQuestions.map((q) => (
              <li key={q.id} className="break-inside-avoid">
                <p className={cn(BODY, 'font-medium')}>{q.question}{several && <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{q.productId === null ? t('demos.all_products') : productName.get(q.productId)}</span>}</p>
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
          )}
          <OpenQuestionGroups groups={openGroups} className={choiceQuestions.length > 0 ? 'mt-4' : undefined} />
        </Section>
      )}

      {content.closingQuestions.length > 0 && (
        <Section {...sectionProps('closing')} icon={Target} title={t('demos.sheet.closing_title')} className="break-inside-avoid">
          <ul className="flex flex-col gap-2">
            {content.closingQuestions.map((c) => (
              <li key={c.productId} className={BODY}>
                <span className="italic">{c.question}</span>
                {several && <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{c.productName}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {content.objections.length > 0 && (
        <Section {...sectionProps('objections')} icon={ShieldQuestion} title={t('demos.sheet.objections_title')}>
          <dl className="flex flex-col gap-3">
            {content.objections.map((o) => (
              <div key={o.id} className="break-inside-avoid">
                <dt className={cn(BODY, 'font-medium')}>{o.question}{several && <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{o.productId === null ? t('demos.all_products') : productName.get(o.productId)}</span>}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300">{o.answer}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {content.competitors.length > 0 && (
        <Section {...sectionProps('competitors')} icon={Swords} title={t('demos.sheet.competitors_title')}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {content.competitors.map((c) => (
              <div key={c.id} className="break-inside-avoid rounded-md border border-gray-200 p-3 dark:border-gray-700">
                <p className={cn(BODY, 'font-semibold')}>{c.competitor}{several && <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{c.productId === null ? t('demos.all_products') : productName.get(c.productId)}</span>}</p>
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

      {rescue.length > 0 && (
        <Section {...sectionProps('rescue')} icon={LifeBuoy} title={t('demos.library.rescue_title')}>
          <dl className="flex flex-col gap-3">
            {rescue.map((r) => (
              <div key={r.id} className="break-inside-avoid">
                <dt className={cn(BODY, 'font-medium')}>{r.question}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300">{r.answer}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </>
  )
}

export function DemoRunSheet({ demo }: { demo: DemoDetail }) {
  const { t, i18n } = useTranslation()
  const roleLabel = useInternalRoleLabel()
  const timeCut = demo.plan.cut.filter((c) => c.reason === 'time')
  const outcomes = [...demo.expectedOutcomes.map((k) => (k === 'other' && demo.expectedOutcomeOther ? demo.expectedOutcomeOther : t(`demos.outcome.${k}`))), ...demo.customOutcomes.map((o) => o.label)]

  const facts: { icon: typeof Info; label: string; value: string }[] = [
    { icon: CalendarClock, label: t('demos.sheet.when'), value: demo.scheduledStart ? formatDemoTime(demo.scheduledStart, i18n.language) : t('demos.no_time') },
    { icon: Clock, label: t('demos.sheet.length'), value: demo.meetingMinutes === null ? t('demos.no_length') : t('demos.minutes', { count: demo.meetingMinutes }) },
    {
      icon: Users, label: t('demos.people.customer'),
      value: demoCustomerSide(demo.roles, demo.customerPeople).map((r) => (r.names.length > 0 ? `${r.role} (${r.names.join(', ')})` : r.role)).join(', ') || t('demos.sheet.not_set'),
    },
    { icon: BadgeCheck, label: t('demos.people.internal'), value: demoInternalPeople(demo).map((p) => { const role = roleLabel(p); return role ? `${p.name} (${role})` : p.name }).join(', ') },
    ...(demo.partnerPeople.length > 0 ? [{ icon: Handshake, label: t('demos.plan_page.people_partners'), value: demo.partnerPeople.map((p) => (p.role ? `${p.name} (${p.role})` : p.name)).join(', ') }] : []),
    ...(demo.products.length > 0 ? [{
      icon: Presentation, label: t('demos.plan_page.step_presenters'),
      value: demo.products.map((pr) => {
        const who = effectivePresenters(demo.presenters, demo.products.map((x) => x.id)).filter((p) => p.productId === pr.id).map((p) => (p.kind === 'owner' ? demo.ownerName : p.name))
        return `${pr.name}: ${who.join(', ') || t('demos.sheet.not_set')}`
      }).join('; '),
    }] : []),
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

      <DemoSheetSections
        content={{ products: demo.products, personas: demo.personas, steps: demo.plan.steps, stepUseCases: demo.useCases, discovery: demo.discovery, closingQuestions: demo.closingQuestions, objections: demo.objections, competitors: demo.competitors }}
        stepsHead={(
            <div className="mb-3 flex flex-wrap gap-1">
              <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.plan.steps_minutes', { count: demo.plan.steps.length, minutes: demo.plan.plannedMinutes })}</span>
              {demo.plan.meetingMinutes !== null && <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.plan.reserve', { minutes: demo.plan.reserveMinutes })}</span>}
              {timeCut.length > 0 && <span className={WARN_PILL}><Scissors className="h-3 w-3" />{t('demos.plan.cut_count', { count: timeCut.length })}</span>}
              <ScriptPlanPills plan={demo.plan} />
            </div>
        )}
        stepsFoot={(timeCut.length > 0 || scriptLeftOut(demo.plan).length > 0) && (
          <>
            {timeCut.length > 0 && (
              <div className="mt-3 break-inside-avoid border-t border-gray-200 pt-3 dark:border-gray-700">
                <p className={LABEL}>{t('demos.plan.cut_title')}</p>
                <p className={cn(BODY, 'mt-1')}>{timeCut.map((c) => `${c.step.title} (${t('demos.minutes', { count: c.step.durationMinutes })})`).join(' · ')}</p>
              </div>
            )}
            <ScriptLeftOut plan={demo.plan} className="mt-3" />
          </>
        )}
      />
    </div>
  )
}
