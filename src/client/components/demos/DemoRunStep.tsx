import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpenText, ChevronDown, Gem, Lightbulb, MessageCircleQuestion, MessagesSquare, Target } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import type { DemoStep } from '../../../shared/demoSteps.js'
import type { DemoUseCaseScript } from '../../../shared/demoUseCases.js'
import { ScriptQuestions, ScriptStories, ScriptValues } from './DemoRunTools.js'

// What the presenter reads on a step: what to say, do and land, then the script
// of the step's use case as folds that start closed (v1.568.0).

const LABEL = 'text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'

export type ScriptPart = 'value' | 'story' | 'ask'
const SCRIPT_TONE: Record<ScriptPart, { box: string; head: string; sub: string }> = {
  value: { box: 'border-sky-200 bg-sky-50/60 dark:border-sky-800 dark:bg-sky-950/30', head: 'text-sky-900 dark:text-sky-100', sub: 'text-sky-700 dark:text-sky-300' },
  story: { box: 'border-violet-200 bg-violet-50/60 dark:border-violet-800 dark:bg-violet-950/30', head: 'text-violet-900 dark:text-violet-100', sub: 'text-violet-700 dark:text-violet-300' },
  ask: { box: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30', head: 'text-emerald-900 dark:text-emerald-100', sub: 'text-emerald-700 dark:text-emerald-300' },
}

export function StepBody({ step }: { step: DemoStep }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      {step.why && (
        <div className="flex gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 lg:hidden dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
          <p><span className="font-semibold">{t('demos.run.why')}: </span>{step.why}</p>
        </div>
      )}
      {step.talkTrack.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className={LABEL}>{t('demos.sheet.say')}</h3>
          {step.talkTrack.map((line, i) => <p key={i} className="text-[17px] leading-relaxed text-gray-900 dark:text-gray-100">{line}</p>)}
        </section>
      )}
      {step.doSteps.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className={LABEL}>{t('demos.sheet.do')}</h3>
          <ol className="flex flex-col gap-2">
            {step.doSteps.map((d, i) => (
              <li key={i} className="flex gap-3 rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-900">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-200">{i + 1}</span>
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 dark:text-gray-100">{d.action}</p>
                  {d.nav && <p className="text-gray-500 dark:text-gray-400">{d.nav}</p>}
                  {d.tip && <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{d.tip}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {step.keyPoints.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className={LABEL}>{t('demos.sheet.land')}</h3>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {step.keyPoints.map((p, i) => (
              <li key={i} className="flex gap-2 text-sm text-gray-800 dark:text-gray-200"><Target className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />{p}</li>
            ))}
          </ul>
        </section>
      )}
      {step.checkIn && (
        <div className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          <MessageCircleQuestion className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p><span className="font-semibold">{t('demos.sheet.check_in')}: </span><span className="italic">{step.checkIn}</span></p>
        </div>
      )}
    </div>
  )
}

/** One fold of the script on the step card: closed it is a single line saying what is inside. */
function ScriptFold({ part, icon: Icon, title, summary, open, onToggle, children }: {
  part: ScriptPart
  icon: ComponentType<{ className?: string }>
  title: string
  summary: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  const tone = SCRIPT_TONE[part]
  return (
    <div className={cn('rounded-lg border px-3 py-2', tone.box)}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center justify-between gap-2 text-left">
        <span className={cn('flex min-w-0 items-center gap-2 text-sm font-semibold', tone.head)}>
          <Icon className="h-4 w-4 shrink-0" />{title}
          <span className={cn('min-w-0 truncate font-normal', tone.sub)}>{summary}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', tone.sub, open && 'rotate-180')} />
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  )
}

/** What the step's use case picked to say (v1.568.0): value statements, stories and questions to ask. */
export function StepScript({ script, questions, open, onToggle }: {
  script: DemoUseCaseScript | null
  /** What to ask at this step: the use case's questions, then the ones tied to the step itself (Ask During, v1.584.0). */
  questions: readonly { id: string; question: string; linked?: boolean }[]
  open: Record<ScriptPart, boolean>
  onToggle: (part: ScriptPart) => void
}) {
  const { t } = useTranslation()
  const values = script?.values ?? []
  const stories = script?.stories ?? []
  if (values.length === 0 && stories.length === 0 && questions.length === 0) return null
  return (
    <section aria-label={t('demos.run.script_label')} className="mt-4 flex flex-col gap-2">
      {values.length > 0 && (
        <ScriptFold part="value" icon={Gem} title={t('demos.use_case.value')} summary={String(values.length)} open={open.value} onToggle={() => onToggle('value')}>
          <ScriptValues values={values} />
        </ScriptFold>
      )}
      {stories.length > 0 && (
        <ScriptFold
          part="story" icon={BookOpenText} title={t('demos.use_case.story')} open={open.story} onToggle={() => onToggle('story')}
          summary={stories.length > 1 ? `${stories[0]!.title} +${stories.length - 1}` : stories[0]!.title}
        >
          <ScriptStories stories={stories} wide />
        </ScriptFold>
      )}
      {questions.length > 0 && (
        <ScriptFold part="ask" icon={MessagesSquare} title={t('demos.run.script_ask')} summary={String(questions.length)} open={open.ask} onToggle={() => onToggle('ask')}>
          <ScriptQuestions questions={questions} />
        </ScriptFold>
      )}
    </section>
  )
}
