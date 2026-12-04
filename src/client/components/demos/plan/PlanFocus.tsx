import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, Circle, Crosshair, ListChecks } from 'lucide-react'
import type { DemoDiscoveryQuestion } from '../../../../shared/demoContent.js'
import { cn } from '../../../lib/utils.js'
import { CARD, ERROR_BOX } from '../demoUi.js'
import { IMPACT_ICON, IMPACT_TEXT } from './PlanDiscovery.js'
import { HINT } from './planUi.js'

// The right column of Plan a Demo: what the discovery answers mean for the
// demo, and whether the plan can be saved yet, with the save buttons.

export function PlanFocus({ questions, answers, onAsk }: {
  questions: readonly DemoDiscoveryQuestion[]
  answers: Readonly<Record<string, string>>
  /** Opens Quick discovery. */
  onAsk: () => void
}) {
  const { t } = useTranslation()
  const answered = questions.filter((q) => answers[q.id]).length
  return (
    <section className={CARD}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100"><Crosshair className="h-4 w-4 text-gray-500 dark:text-gray-400" />{t('demos.plan_page.focus_title')}</h2>
        {questions.length > 0 && <span className={HINT}>{t('demos.plan_page.focus_count', { answered, total: questions.length })}</span>}
      </div>
      {questions.length === 0
        ? <p className={HINT}>{t('demos.plan_page.focus_empty')}</p>
        : (
          <ul className="flex flex-col gap-2">
            {questions.map((q) => {
              const answer = answers[q.id]
              const picked = answer ? q.options.find((o) => o.label === answer) ?? null : null
              if (!picked) {
                return (
                  <li key={q.id}>
                    <button type="button" onClick={onAsk} className="flex w-full items-start gap-2 text-left text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">
                      <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span><span className="font-semibold">{t('demos.plan_page.discovery_ask')}</span> {q.question}</span>
                    </button>
                  </li>
                )
              }
              const Icon = IMPACT_ICON[picked.impactType]
              return (
                <li key={q.id} className={cn('flex items-start gap-2 text-xs', IMPACT_TEXT[picked.impactType])}>
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="text-gray-800 dark:text-gray-200">{picked.impactText || picked.label}</span>
                </li>
              )
            })}
          </ul>
        )}
    </section>
  )
}

export function PlanReady({ done, missing, error, children }: {
  /** What is already in place, one line each. */
  done: readonly string[]
  /** What still stops the save, one line each. */
  missing: readonly string[]
  error: string | null
  /** The Cancel and Save buttons. */
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <section className={CARD}>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100"><ListChecks className="h-4 w-4 text-gray-500 dark:text-gray-400" />{t('demos.plan_page.ready_title')}</h2>
      <ul className="mb-3 flex flex-col gap-1 text-xs">
        {done.map((d) => <li key={d} className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="text-gray-700 dark:text-gray-300">{d}</span></li>)}
        {missing.map((m) => <li key={m} className="flex items-start gap-1.5 text-red-600 dark:text-red-400"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{m}</span></li>)}
      </ul>
      {error && <div className={cn(ERROR_BOX, 'mb-3')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}
      <div className="flex flex-wrap justify-end gap-2">{children}</div>
    </section>
  )
}
